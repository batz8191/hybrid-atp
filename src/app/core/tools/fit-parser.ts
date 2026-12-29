/**
 * Pure-TypeScript Garmin FIT binary protocol parser & endurance workout metrics analyzer.
 * Supports normal & compressed-timestamp data records, little/big endian, and developer fields.
 */

export interface FitRecordSample {
  /** Raw FIT timestamp (seconds since FIT epoch) */
  timestamp?: number;
  /** Elapsed seconds from the first record (0-based) */
  elapsedSeconds: number;
  power?: number;
  heartRate?: number;
  distance?: number;
  /** Instantaneous speed in meters/second */
  speedMs?: number;
}

export interface FitTimeRangeInput {
  id: string;
  startSeconds: number;
  endSeconds: number;
  label?: string;
}

export interface FitIntervalMetrics {
  index: number;
  id: string;
  label: string;
  kind: 'work' | 'gap';
  startSeconds: number;
  endSeconds: number;
  durationSeconds: number;
  recordCount: number;
  distanceMeters: number;
  avgSpeedMs: number | null;
  maxSpeedMs: number | null;
  avgPower: number | null;
  maxPower: number | null;
  normalizedPower: number | null;
  powerStdDev: number | null;
  avgHr: number | null;
  maxHr: number | null;
  intensityFactor: number | null;
  tss: number | null;
  tssSource: 'power' | 'hr' | 'none';
  calories: number | null;
}

export interface FitAnalysisResult {
  fileName: string;
  sport: string;
  recordCount: number;
  durationSeconds: number;
  distanceMeters: number;
  avgSpeedMs: number | null;
  maxSpeedMs: number | null;
  avgPower: number | null;
  maxPower: number | null;
  normalizedPower: number | null;
  powerStdDev: number | null;
  avgHr: number | null;
  maxHr: number | null;
  intensityFactor: number | null;
  tss: number | null;
  tssSource: 'power' | 'hr' | 'none';
  calories: number | null;
  caloriesSource: 'fit-session' | 'power-kj' | 'none';
  ftpUsed: number;
  lthrUsed: number;
  /** Normalized per-record samples (with 0-based elapsedSeconds) for interval slicing */
  records: FitRecordSample[];
}

interface FieldDef {
  num: number;
  size: number;
  baseType: number;
}

interface LocalMessageDef {
  globalMsgNum: number;
  littleEndian: boolean;
  fields: FieldDef[];
  devFieldsSize: number;
}

interface RawFitRecordSample {
  timestamp?: number;
  power?: number;
  heartRate?: number;
  distance?: number;
  speedMs?: number;
}

interface FitSessionSummary {
  sport?: number;
  totalTimerTime?: number;
  totalElapsedTime?: number;
  totalDistance?: number;
  totalCalories?: number;
  avgSpeedMs?: number;
  maxSpeedMs?: number;
  avgHeartRate?: number;
  maxHeartRate?: number;
  avgPower?: number;
  maxPower?: number;
}

const SPORT_NAMES: Record<number, string> = {
  0: 'Generic',
  1: 'Running',
  2: 'Cycling',
  3: 'Transition',
  4: 'Fitness Equipment',
  5: 'Swimming',
  10: 'Training',
  11: 'Walking',
  15: 'Rowing',
  17: 'Hiking',
};

function readFieldValue(
  view: DataView,
  offset: number,
  size: number,
  baseType: number,
  littleEndian: boolean,
): number | null {
  const typeNum = baseType & 0x1f;
  if (offset + size > view.byteLength) return null;

  switch (typeNum) {
    case 0: // enum
    case 2: // uint8
    case 10: {
      // uint8z
      const v = view.getUint8(offset);
      const invalid = typeNum === 10 ? 0x00 : 0xff;
      return v === invalid ? null : v;
    }
    case 1: {
      // sint8
      const v = view.getInt8(offset);
      return v === 0x7f ? null : v;
    }
    case 3: {
      // sint16
      if (size < 2) return null;
      const v = view.getInt16(offset, littleEndian);
      return v === 0x7fff ? null : v;
    }
    case 4: // uint16
    case 11: {
      // uint16z
      if (size < 2) return null;
      const v = view.getUint16(offset, littleEndian);
      const invalid = typeNum === 11 ? 0x0000 : 0xffff;
      return v === invalid ? null : v;
    }
    case 5: {
      // sint32
      if (size < 4) return null;
      const v = view.getInt32(offset, littleEndian);
      return v === 0x7fffffff ? null : v;
    }
    case 6: // uint32
    case 12: {
      // uint32z
      if (size < 4) return null;
      const v = view.getUint32(offset, littleEndian);
      const invalid = typeNum === 12 ? 0x00000000 : 0xffffffff;
      return v === invalid ? null : v;
    }
    case 8: {
      // float32
      if (size < 4) return null;
      const v = view.getFloat32(offset, littleEndian);
      return Number.isFinite(v) ? v : null;
    }
    case 9: {
      // float64
      if (size < 8) return null;
      const v = view.getFloat64(offset, littleEndian);
      return Number.isFinite(v) ? v : null;
    }
    default:
      return null;
  }
}

/**
 * Parses a binary .FIT file buffer and computes NP, IF, TSS, Calories, Power StdDev, Avg/Max Power & HR.
 */
export function parseFitFile(
  buffer: ArrayBuffer,
  fileName: string,
  ftpWatts: number,
  thresholdHrBpm: number,
): FitAnalysisResult {
  if (buffer.byteLength < 14) {
    throw new Error('File is too small to be a valid FIT file.');
  }

  const view = new DataView(buffer);
  const headerSize = view.getUint8(0);
  if (headerSize !== 12 && headerSize !== 14) {
    throw new Error(`Invalid FIT header size (${headerSize}).`);
  }

  const sig =
    String.fromCharCode(
      view.getUint8(8),
      view.getUint8(9),
      view.getUint8(10),
      view.getUint8(11),
    );
  if (sig !== '.FIT') {
    throw new Error('Missing ".FIT" signature — please upload a valid Garmin/ANT+ .fit file.');
  }

  const dataSize = view.getUint32(4, true);
  const dataEnd = Math.min(buffer.byteLength, headerSize + dataSize);

  const localDefs = new Map<number, LocalMessageDef>();
  const records: RawFitRecordSample[] = [];
  const session: FitSessionSummary = {};

  let offset = headerSize;
  let lastTimestamp = 0;

  while (offset < dataEnd) {
    const recordHeader = view.getUint8(offset++);
    const isCompressedTimestamp = (recordHeader & 0x80) !== 0;

    if (!isCompressedTimestamp && (recordHeader & 0x40) !== 0) {
      // Definition message
      const hasDevFields = (recordHeader & 0x20) !== 0;
      const localMsgType = recordHeader & 0x0f;
      offset += 1; // reserved
      const architecture = view.getUint8(offset++);
      const littleEndian = architecture === 0;
      const globalMsgNum = view.getUint16(offset, littleEndian);
      offset += 2;
      const numFields = view.getUint8(offset++);

      const fields: FieldDef[] = [];
      for (let i = 0; i < numFields; i++) {
        if (offset + 3 > dataEnd) break;
        const num = view.getUint8(offset++);
        const size = view.getUint8(offset++);
        const baseType = view.getUint8(offset++);
        fields.push({ num, size, baseType });
      }

      let devFieldsSize = 0;
      if (hasDevFields && offset < dataEnd) {
        const numDevFields = view.getUint8(offset++);
        for (let i = 0; i < numDevFields; i++) {
          if (offset + 3 > dataEnd) break;
          offset += 1; // field number
          devFieldsSize += view.getUint8(offset++);
          offset += 1; // dev data index
        }
      }

      localDefs.set(localMsgType, { globalMsgNum, littleEndian, fields, devFieldsSize });
      continue;
    }

    // Data message (normal or compressed timestamp)
    const localMsgType = isCompressedTimestamp ? (recordHeader >> 5) & 0x03 : recordHeader & 0x0f;
    const def = localDefs.get(localMsgType);
    if (!def) {
      break;
    }

    let compressedTs: number | undefined;
    if (isCompressedTimestamp) {
      const timeOffset = recordHeader & 0x1f;
      if (timeOffset >= (lastTimestamp & 0x1f)) {
        lastTimestamp = (lastTimestamp & ~0x1f) + timeOffset;
      } else {
        lastTimestamp = (lastTimestamp & ~0x1f) + 0x20 + timeOffset;
      }
      compressedTs = lastTimestamp;
    }

    const isRecordMsg = def.globalMsgNum === 20;
    const isSessionMsg = def.globalMsgNum === 18;
    const sample: RawFitRecordSample = compressedTs !== undefined ? { timestamp: compressedTs } : {};

    for (const f of def.fields) {
      if (offset + f.size > dataEnd) {
        offset = dataEnd;
        break;
      }

      if (isRecordMsg) {
        if (f.num === 253) {
          const ts = readFieldValue(view, offset, f.size, f.baseType, def.littleEndian);
          if (ts !== null) {
            lastTimestamp = ts;
            sample.timestamp = ts;
          }
        } else if (f.num === 3) {
          const hr = readFieldValue(view, offset, f.size, f.baseType, def.littleEndian);
          if (hr !== null && hr > 0 && hr < 250) sample.heartRate = hr;
        } else if (f.num === 7) {
          const pwr = readFieldValue(view, offset, f.size, f.baseType, def.littleEndian);
          if (pwr !== null && pwr >= 0 && pwr < 3500) sample.power = pwr;
        } else if (f.num === 5) {
          const dist = readFieldValue(view, offset, f.size, f.baseType, def.littleEndian);
          if (dist !== null && dist >= 0) sample.distance = dist / 100;
        } else if (f.num === 6 || f.num === 73) {
          // speed (6) or enhanced_speed (73), scaled by 1000 -> m/s
          const spd = readFieldValue(view, offset, f.size, f.baseType, def.littleEndian);
          if (spd !== null && spd >= 0 && spd < 50_000) sample.speedMs = spd / 1000;
        }
      } else if (isSessionMsg) {
        const val = readFieldValue(view, offset, f.size, f.baseType, def.littleEndian);
        if (val !== null) {
          if (f.num === 5) session.sport = val;
          else if (f.num === 7) session.totalElapsedTime = val / 1000;
          else if (f.num === 8) session.totalTimerTime = val / 1000;
          else if (f.num === 9) session.totalDistance = val / 100;
          else if (f.num === 11) session.totalCalories = val;
          else if (f.num === 14 || f.num === 124) session.avgSpeedMs = val / 1000;
          else if (f.num === 15 || f.num === 125) session.maxSpeedMs = val / 1000;
          else if (f.num === 16) session.avgHeartRate = val;
          else if (f.num === 17) session.maxHeartRate = val;
          else if (f.num === 20) session.avgPower = val;
          else if (f.num === 21) session.maxPower = val;
        }
      } else if (f.num === 253) {
        const ts = readFieldValue(view, offset, f.size, f.baseType, def.littleEndian);
        if (ts !== null) lastTimestamp = ts;
      }

      offset += f.size;
    }

    offset += def.devFieldsSize;

    if (isRecordMsg) {
      records.push(sample);
    }
  }

  return computeFitMetrics(records, session, fileName, ftpWatts, thresholdHrBpm);
}

function attachElapsedSeconds(rawRecords: readonly RawFitRecordSample[]): FitRecordSample[] {
  const firstTs = rawRecords.find((r) => r.timestamp !== undefined)?.timestamp;
  return rawRecords.map((r, idx) => ({
    ...r,
    elapsedSeconds:
      firstTs !== undefined && r.timestamp !== undefined ? Math.max(0, r.timestamp - firstTs) : idx,
  }));
}

function computeFitMetrics(
  rawRecords: readonly RawFitRecordSample[],
  session: FitSessionSummary,
  fileName: string,
  ftpWatts: number,
  thresholdHrBpm: number,
): FitAnalysisResult {
  const records = attachElapsedSeconds(rawRecords);
  const powerSamples = records.map((r) => r.power).filter((v): v is number => v !== undefined);
  const hrSamples = records.map((r) => r.heartRate).filter((v): v is number => v !== undefined);
  const timestamps = records.map((r) => r.timestamp).filter((v): v is number => v !== undefined);

  let durationSeconds = session.totalTimerTime ?? session.totalElapsedTime ?? 0;
  if (durationSeconds <= 0 && timestamps.length >= 2) {
    durationSeconds = Math.max(1, timestamps[timestamps.length - 1] - timestamps[0]);
  } else if (durationSeconds <= 0) {
    durationSeconds = records.length;
  }

  const lastDist = [...records].reverse().find((r) => r.distance !== undefined)?.distance ?? 0;
  const distanceMeters = Math.round(session.totalDistance ?? lastDist);

  // Speed stats (used for running pace)
  const speedSamples = records
    .map((r) => r.speedMs)
    .filter((v): v is number => v !== undefined && v > 0);
  let avgSpeedMs: number | null = null;
  if (distanceMeters > 0 && durationSeconds > 0) {
    avgSpeedMs = Math.round((distanceMeters / durationSeconds) * 1000) / 1000;
  } else if (session.avgSpeedMs !== undefined && session.avgSpeedMs > 0) {
    avgSpeedMs = Math.round(session.avgSpeedMs * 1000) / 1000;
  } else if (speedSamples.length > 0) {
    const meanSpd = speedSamples.reduce((a, b) => a + b, 0) / speedSamples.length;
    avgSpeedMs = Math.round(meanSpd * 1000) / 1000;
  }

  let maxSpeedMs: number | null = null;
  if (speedSamples.length > 0) {
    maxSpeedMs = Math.round(Math.max(...speedSamples) * 1000) / 1000;
  } else if (session.maxSpeedMs !== undefined && session.maxSpeedMs > 0) {
    maxSpeedMs = Math.round(session.maxSpeedMs * 1000) / 1000;
  }

  // Power stats
  let avgPower: number | null = null;
  let maxPower: number | null = null;
  let normalizedPower: number | null = null;
  let powerStdDev: number | null = null;

  if (powerSamples.length > 0) {
    const sum = powerSamples.reduce((a, b) => a + b, 0);
    const mean = sum / powerSamples.length;
    avgPower = Math.round(mean);
    maxPower = Math.max(...powerSamples);
    const variance =
      powerSamples.reduce((acc, p) => acc + Math.pow(p - mean, 2), 0) / powerSamples.length;
    powerStdDev = Math.round(Math.sqrt(variance) * 10) / 10;
    normalizedPower = computeNormalizedPower(records);
  } else if (session.avgPower !== undefined) {
    avgPower = Math.round(session.avgPower);
    maxPower = session.maxPower ?? null;
    normalizedPower = avgPower;
  }

  // Heart rate stats
  let avgHr: number | null = null;
  let maxHr: number | null = null;
  if (hrSamples.length > 0) {
    avgHr = Math.round(hrSamples.reduce((a, b) => a + b, 0) / hrSamples.length);
    maxHr = Math.max(...hrSamples);
  } else if (session.avgHeartRate !== undefined) {
    avgHr = Math.round(session.avgHeartRate);
    maxHr = session.maxHeartRate ?? null;
  }

  // Intensity Factor & TSS
  let intensityFactor: number | null = null;
  let tss: number | null = null;
  let tssSource: 'power' | 'hr' | 'none' = 'none';

  if (normalizedPower !== null && ftpWatts > 0 && durationSeconds > 0) {
    const rawIf = normalizedPower / ftpWatts;
    intensityFactor = Math.round(rawIf * 100) / 100;
    tss = Math.round(((durationSeconds * normalizedPower * rawIf) / (ftpWatts * 3600)) * 100);
    tssSource = 'power';
  } else if (avgHr !== null && thresholdHrBpm > 0 && durationSeconds > 0) {
    const rawIf = avgHr / thresholdHrBpm;
    intensityFactor = Math.round(rawIf * 100) / 100;
    tss = Math.round((durationSeconds / 3600) * rawIf * rawIf * 100);
    tssSource = 'hr';
  }

  // Calories
  let calories: number | null = null;
  let caloriesSource: 'fit-session' | 'power-kj' | 'none' = 'none';
  if (session.totalCalories !== undefined && session.totalCalories > 0) {
    calories = Math.round(session.totalCalories);
    caloriesSource = 'fit-session';
  } else if (avgPower !== null && durationSeconds > 0) {
    // 1 kJ mechanical cycling work ≈ 1 kcal metabolic energy at ~24% efficiency
    calories = Math.round((avgPower * durationSeconds) / 1000);
    caloriesSource = 'power-kj';
  }

  return {
    fileName,
    sport: session.sport !== undefined ? (SPORT_NAMES[session.sport] ?? 'Activity') : 'Activity',
    recordCount: records.length,
    durationSeconds: Math.round(durationSeconds),
    distanceMeters,
    avgSpeedMs,
    maxSpeedMs,
    avgPower,
    maxPower,
    normalizedPower,
    powerStdDev,
    avgHr,
    maxHr,
    intensityFactor,
    tss,
    tssSource,
    calories,
    caloriesSource,
    ftpUsed: ftpWatts,
    lthrUsed: thresholdHrBpm,
    records,
  };
}

/**
 * Parses a time string into seconds:
 * - "MM:SS" (e.g. "10:01" -> 601)
 * - "HH:MM:SS" (e.g. "1:05:30" -> 3930)
 * - "0" -> 0, "10m" -> 600, "90s" -> 90
 */
export function parseTimeToSeconds(raw: string): number | null {
  const cleaned = raw.trim().toLowerCase();
  if (!cleaned) return null;

  if (/^\d+:\d{1,2}(:\d{1,2})?$/.test(cleaned)) {
    const parts = cleaned.split(':').map(Number);
    if (parts.some((n) => !Number.isFinite(n) || n < 0)) return null;
    if (parts.length === 2) {
      const [m, s] = parts;
      if (s >= 60) return null;
      return m * 60 + s;
    }
    const [h, m, s] = parts;
    if (m >= 60 || s >= 60) return null;
    return h * 3600 + m * 60 + s;
  }

  if (/^\d+(\.\d+)?m$/.test(cleaned)) {
    return Math.round(Number(cleaned.slice(0, -1)) * 60);
  }
  if (/^\d+(\.\d+)?s$/.test(cleaned)) {
    return Math.round(Number(cleaned.slice(0, -1)));
  }
  if (/^\d+$/.test(cleaned)) {
    return Number(cleaned);
  }

  return null;
}

/**
 * Formats elapsed seconds as "M:SS" (or "H:MM:SS" when >= 1 hour).
 */
export function formatElapsedTime(totalSeconds: number): string {
  const clamped = Math.max(0, Math.round(totalSeconds));
  const h = Math.floor(clamped / 3600);
  const m = Math.floor((clamped % 3600) / 60);
  const s = clamped % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${m}:${String(s).padStart(2, '0')}`;
}

/**
 * Parses a comma/newline/semicolon-separated list of ranges such as:
 *   "10:01-20:01, 30:05-40:05"
 * Supports optional labels ("Threshold 1: 10:00-20:00") and "-", "–", "to" separators.
 */
export function parseTimeRangesInput(raw: string): {
  ranges: { startSeconds: number; endSeconds: number; label?: string }[];
  errors: string[];
} {
  const ranges: { startSeconds: number; endSeconds: number; label?: string }[] = [];
  const errors: string[] = [];

  const chunks = raw
    .split(/[,;\n]+/)
    .map((c) => c.trim())
    .filter(Boolean);

  for (const chunk of chunks) {
    let label: string | undefined;
    let body = chunk;

    // Optional leading "Label: 10:00-20:00" (only when text before ':' is not numeric)
    const labelMatch = chunk.match(/^([^0-9][^:]*?)\s*:\s*(.+)$/);
    if (labelMatch) {
      label = labelMatch[1].trim();
      body = labelMatch[2].trim();
    }

    const parts = body.split(/\s*(?:-|–|—|\bto\b)\s*/i);
    if (parts.length !== 2) {
      errors.push(`Invalid range "${chunk}" — use format like 10:01-20:01.`);
      continue;
    }

    const startSeconds = parseTimeToSeconds(parts[0]);
    const endSeconds = parseTimeToSeconds(parts[1]);

    if (startSeconds === null || endSeconds === null) {
      errors.push(`Could not parse times in "${chunk}" — use MM:SS or H:MM:SS.`);
      continue;
    }
    if (endSeconds <= startSeconds) {
      errors.push(`End time must be after start time in "${chunk}".`);
      continue;
    }

    ranges.push({ startSeconds, endSeconds, label });
  }

  return { ranges, errors };
}

/**
 * Partitions the full workout [0, analysis.durationSeconds] using the user's defined ranges,
 * automatically filling leading (warmup), intermediate (recovery), and trailing (cooldown) gaps
 * so every second of the workout belongs to a clean, non-overlapping interval.
 */
export function computeFitIntervals(
  analysis: FitAnalysisResult,
  userRanges: readonly FitTimeRangeInput[],
): FitIntervalMetrics[] {
  const totalSec = Math.max(0, Math.round(analysis.durationSeconds));
  if (totalSec <= 0 || userRanges.length === 0) {
    return [];
  }

  // Sort, clamp to [0, totalSec], and prevent overlaps
  const sortedWork = [...userRanges]
    .map((r) => ({
      ...r,
      startSeconds: Math.max(0, Math.min(totalSec, Math.round(r.startSeconds))),
      endSeconds: Math.max(0, Math.min(totalSec, Math.round(r.endSeconds))),
    }))
    .filter((r) => r.endSeconds > r.startSeconds)
    .sort((a, b) => a.startSeconds - b.startSeconds || a.endSeconds - b.endSeconds);

  if (sortedWork.length === 0) {
    return [];
  }

  const normalizedWork: FitTimeRangeInput[] = [];
  for (const r of sortedWork) {
    const prev = normalizedWork[normalizedWork.length - 1];
    if (!prev) {
      normalizedWork.push(r);
      continue;
    }
    const minStart = prev.endSeconds + 1;
    if (r.endSeconds <= minStart) continue;
    normalizedWork.push({
      ...r,
      startSeconds: Math.max(r.startSeconds, minStart),
    });
  }

  interface PartitionSpec {
    id: string;
    label: string;
    kind: 'work' | 'gap';
    startSeconds: number;
    endSeconds: number;
    /** Exact record-slicing bounds [sliceStart, sliceEnd] inclusive */
    sliceStart: number;
    sliceEnd: number;
  }

  const specs: PartitionSpec[] = [];
  let cursor = 0;
  let workCounter = 0;
  let recoveryCounter = 0;

  for (let i = 0; i < normalizedWork.length; i++) {
    const w = normalizedWork[i];

    // Emit gap before this work range if there is space
    if (w.startSeconds > cursor) {
      const gapEnd = Math.max(cursor, w.startSeconds - 1);
      const isWarmup = cursor === 0;
      const gapLabel = isWarmup ? 'Warmup' : `Recovery ${++recoveryCounter}`;
      specs.push({
        id: `gap-${i}`,
        label: gapLabel,
        kind: 'gap',
        startSeconds: cursor,
        endSeconds: gapEnd,
        sliceStart: cursor,
        sliceEnd: w.startSeconds - 1,
      });
    }

    workCounter += 1;
    specs.push({
      id: w.id || `work-${workCounter}`,
      label: w.label?.trim() || `Interval ${workCounter}`,
      kind: 'work',
      startSeconds: w.startSeconds,
      endSeconds: w.endSeconds,
      sliceStart: w.startSeconds,
      sliceEnd: w.endSeconds,
    });

    cursor = w.endSeconds + 1;
  }

  // Emit trailing cooldown gap if the last range ends before the workout finishes
  if (cursor < totalSec) {
    specs.push({
      id: 'gap-end',
      label: 'Cooldown',
      kind: 'gap',
      startSeconds: cursor,
      endSeconds: totalSec,
      sliceStart: cursor,
      sliceEnd: totalSec,
    });
  }

  const totalWorkDuration = Math.max(1, totalSec);

  return specs.map((spec, idx) => {
    const slice = analysis.records.filter(
      (r) => r.elapsedSeconds >= spec.sliceStart && r.elapsedSeconds <= spec.sliceEnd,
    );

    const powerSamples = slice.map((r) => r.power).filter((v): v is number => v !== undefined);
    const hrSamples = slice.map((r) => r.heartRate).filter((v): v is number => v !== undefined);
    const distSamples = slice.map((r) => r.distance).filter((v): v is number => v !== undefined);

    const spanSec =
      spec.kind === 'work'
        ? Math.max(1, spec.endSeconds - spec.startSeconds)
        : Math.max(1, spec.endSeconds - spec.startSeconds + (spec.startSeconds === 0 ? 0 : 1));
    const durationSeconds = spec.startSeconds === 0 && spec.endSeconds === 0 ? 1 : spanSec;

    const distanceMeters =
      distSamples.length >= 2
        ? Math.max(0, Math.round(distSamples[distSamples.length - 1] - distSamples[0]))
        : 0;

    const speedSamples = slice
      .map((r) => r.speedMs)
      .filter((v): v is number => v !== undefined && v > 0);
    let avgSpeedMs: number | null = null;
    if (distanceMeters > 0 && durationSeconds > 0) {
      avgSpeedMs = Math.round((distanceMeters / durationSeconds) * 1000) / 1000;
    } else if (speedSamples.length > 0) {
      const meanSpd = speedSamples.reduce((a, b) => a + b, 0) / speedSamples.length;
      avgSpeedMs = Math.round(meanSpd * 1000) / 1000;
    }
    const maxSpeedMs =
      speedSamples.length > 0 ? Math.round(Math.max(...speedSamples) * 1000) / 1000 : null;

    let avgPower: number | null = null;
    let maxPower: number | null = null;
    let normalizedPower: number | null = null;
    let powerStdDev: number | null = null;

    if (powerSamples.length > 0) {
      const sum = powerSamples.reduce((a, b) => a + b, 0);
      const mean = sum / powerSamples.length;
      avgPower = Math.round(mean);
      maxPower = Math.max(...powerSamples);
      const variance =
        powerSamples.reduce((acc, p) => acc + Math.pow(p - mean, 2), 0) / powerSamples.length;
      powerStdDev = Math.round(Math.sqrt(variance) * 10) / 10;
      normalizedPower = computeNormalizedPower(slice);
    }

    let avgHr: number | null = null;
    let maxHr: number | null = null;
    if (hrSamples.length > 0) {
      avgHr = Math.round(hrSamples.reduce((a, b) => a + b, 0) / hrSamples.length);
      maxHr = Math.max(...hrSamples);
    }

    let intensityFactor: number | null = null;
    let tss: number | null = null;
    let tssSource: 'power' | 'hr' | 'none' = 'none';

    if (normalizedPower !== null && analysis.ftpUsed > 0) {
      const rawIf = normalizedPower / analysis.ftpUsed;
      intensityFactor = Math.round(rawIf * 100) / 100;
      tss = Math.round(((durationSeconds * normalizedPower * rawIf) / (analysis.ftpUsed * 3600)) * 100);
      tssSource = 'power';
    } else if (avgHr !== null && analysis.lthrUsed > 0) {
      const rawIf = avgHr / analysis.lthrUsed;
      intensityFactor = Math.round(rawIf * 100) / 100;
      tss = Math.round((durationSeconds / 3600) * rawIf * rawIf * 100);
      tssSource = 'hr';
    }

    let calories: number | null = null;
    if (avgPower !== null) {
      calories = Math.round((avgPower * durationSeconds) / 1000);
    } else if (analysis.calories !== null) {
      calories = Math.round(analysis.calories * (durationSeconds / totalWorkDuration));
    }

    return {
      index: idx + 1,
      id: spec.id,
      label: spec.label,
      kind: spec.kind,
      startSeconds: spec.startSeconds,
      endSeconds: spec.endSeconds,
      durationSeconds,
      recordCount: slice.length,
      distanceMeters,
      avgSpeedMs,
      maxSpeedMs,
      avgPower,
      maxPower,
      normalizedPower,
      powerStdDev,
      avgHr,
      maxHr,
      intensityFactor,
      tss,
      tssSource,
      calories,
    };
  });
}

/**
 * Exact Coggan Normalized Power (NP):
 * 30-second rolling average power raised to the 4th power, averaged, then 4th root.
 */
function computeNormalizedPower(records: readonly FitRecordSample[]): number | null {
  const pts = records.filter((r) => r.power !== undefined);
  if (pts.length === 0) return null;

  // Build 1-second array (interpolating or holding short gaps up to 5s)
  const series: number[] = [];
  for (let i = 0; i < pts.length; i++) {
    const cur = pts[i];
    if (i > 0 && cur.timestamp !== undefined && pts[i - 1].timestamp !== undefined) {
      const dt = cur.timestamp - pts[i - 1].timestamp!;
      if (dt > 1 && dt <= 10) {
        const prevP = pts[i - 1].power!;
        for (let step = 1; step < dt; step++) {
          series.push(prevP + ((cur.power! - prevP) * step) / dt);
        }
      }
    }
    series.push(cur.power!);
  }

  if (series.length < 30) {
    const mean = series.reduce((a, b) => a + b, 0) / series.length;
    return Math.round(mean);
  }

  let rollingSum = 0;
  let fourthPowerSum = 0;
  let count = 0;

  for (let i = 0; i < series.length; i++) {
    rollingSum += series[i];
    if (i >= 30) {
      rollingSum -= series[i - 30];
    }
    if (i >= 29) {
      const avg30 = rollingSum / 30;
      fourthPowerSum += Math.pow(avg30, 4);
      count += 1;
    }
  }

  return count > 0 ? Math.round(Math.pow(fourthPowerSum / count, 0.25)) : null;
}

export function isRunLikeSport(sport: string): boolean {
  const s = (sport || '').toLowerCase();
  return s.includes('run') || s.includes('walk') || s.includes('hik');
}

export function speedMsToPaceSeconds(
  speedMs: number | null | undefined,
  distanceUnit: 'mi' | 'km',
): number | null {
  if (speedMs === null || speedMs === undefined || !Number.isFinite(speedMs) || speedMs <= 0.1) {
    return null;
  }
  const metersPerUnit = distanceUnit === 'km' ? 1000 : 1609.344;
  return Math.round(metersPerUnit / speedMs);
}

/**
 * Generates a real valid binary .FIT running workout file in memory (40-min threshold run:
 * 10m warmup @8:30/mi, 2x(10m @7:00/mi, 5m @9:00/mi)).
 */
export function createSampleRunFitBuffer(): ArrayBuffer {
  const numSeconds = 40 * 60;
  // Record msg 20: timestamp (4), hr (1), distance (4), speed (2) = 11 bytes/record
  const defRecordSize = 6 + 4 * 3;
  const recordMsgSize = 1 + 11;
  // Session msg 18: sport (1), total_timer_time (4), total_calories (2) = 7 bytes
  const defSessionSize = 6 + 3 * 3;
  const sessionMsgSize = 1 + 7;

  const dataSize = defRecordSize + numSeconds * recordMsgSize + defSessionSize + sessionMsgSize;
  const headerSize = 14;
  const buffer = new ArrayBuffer(headerSize + dataSize + 2);
  const view = new DataView(buffer);

  view.setUint8(0, headerSize);
  view.setUint8(1, 0x20);
  view.setUint16(2, 2100, true);
  view.setUint32(4, dataSize, true);
  view.setUint8(8, '.'.charCodeAt(0));
  view.setUint8(9, 'F'.charCodeAt(0));
  view.setUint8(10, 'I'.charCodeAt(0));
  view.setUint8(11, 'T'.charCodeAt(0));
  view.setUint16(12, 0, true);

  let off = headerSize;

  // Definition: local 0 -> global 20 (record)
  view.setUint8(off++, 0x40);
  view.setUint8(off++, 0);
  view.setUint8(off++, 0);
  view.setUint16(off, 20, true);
  off += 2;
  view.setUint8(off++, 4);
  view.setUint8(off++, 253);
  view.setUint8(off++, 4);
  view.setUint8(off++, 0x86);
  view.setUint8(off++, 3);
  view.setUint8(off++, 1);
  view.setUint8(off++, 0x02);
  view.setUint8(off++, 5);
  view.setUint8(off++, 4);
  view.setUint8(off++, 0x86);
  view.setUint8(off++, 6);
  view.setUint8(off++, 2);
  view.setUint8(off++, 0x84);

  const baseTs = 1_100_000_000;
  let distMeters = 0;

  for (let s = 0; s < numSeconds; s++) {
    let speedMs = 1609.344 / 510; // 8:30 /mi warmup (~3.156 m/s)
    let hr = 142;
    if (s >= 600 && s < 1200) {
      speedMs = 1609.344 / 420; // 7:00 /mi threshold (~3.832 m/s)
      hr = 165;
    } else if (s >= 1200 && s < 1500) {
      speedMs = 1609.344 / 540; // 9:00 /mi recovery (~2.980 m/s)
      hr = 146;
    } else if (s >= 1500 && s < 2100) {
      speedMs = 1609.344 / 415; // 6:55 /mi threshold (~3.878 m/s)
      hr = 169;
    } else if (s >= 2100) {
      speedMs = 1609.344 / 540; // 9:00 /mi cooldown
      hr = 140;
    }
    distMeters += speedMs;

    view.setUint8(off++, 0x00);
    view.setUint32(off, baseTs + s, true);
    off += 4;
    view.setUint8(off++, hr);
    view.setUint32(off, Math.round(distMeters * 100), true);
    off += 4;
    view.setUint16(off, Math.round(speedMs * 1000), true);
    off += 2;
  }

  // Definition: local 1 -> global 18 (session)
  view.setUint8(off++, 0x41);
  view.setUint8(off++, 0);
  view.setUint8(off++, 0);
  view.setUint16(off, 18, true);
  off += 2;
  view.setUint8(off++, 3);
  view.setUint8(off++, 5);
  view.setUint8(off++, 1);
  view.setUint8(off++, 0x00);
  view.setUint8(off++, 8);
  view.setUint8(off++, 4);
  view.setUint8(off++, 0x86);
  view.setUint8(off++, 11);
  view.setUint8(off++, 2);
  view.setUint8(off++, 0x84);

  view.setUint8(off++, 0x01);
  view.setUint8(off++, 1); // Running
  view.setUint32(off, numSeconds * 1000, true);
  off += 4;
  view.setUint16(off, 620, true);
  off += 2;

  return buffer;
}

/**
 * Generates a real valid binary .FIT workout file in memory (45-min threshold interval ride)
 * so users can test the FIT Analyzer immediately without hunting for a file.
 */
export function createSampleFitBuffer(): ArrayBuffer {
  const numSeconds = 45 * 60; // 45-min ride: 10m warmup @185W, 2x(10m @255W, 5m @160W), 5m cooldown @155W
  // Definition for message 20 (record): 4 fields (timestamp u32, hr u8, power u16, distance u32) = 11 bytes/record
  const defRecordSize = 6 + 4 * 3; // 18 bytes
  const recordMsgSize = 1 + 11; // 12 bytes
  // Definition for message 18 (session): 3 fields (sport u8, total_timer_time u32, total_calories u16) = 7 bytes
  const defSessionSize = 6 + 3 * 3; // 15 bytes
  const sessionMsgSize = 1 + 7; // 8 bytes

  const dataSize = defRecordSize + numSeconds * recordMsgSize + defSessionSize + sessionMsgSize;
  const headerSize = 14;
  const buffer = new ArrayBuffer(headerSize + dataSize + 2);
  const view = new DataView(buffer);

  // Header
  view.setUint8(0, headerSize);
  view.setUint8(1, 0x20); // protocol 2.0
  view.setUint16(2, 2100, true);
  view.setUint32(4, dataSize, true);
  view.setUint8(8, '.'.charCodeAt(0));
  view.setUint8(9, 'F'.charCodeAt(0));
  view.setUint8(10, 'I'.charCodeAt(0));
  view.setUint8(11, 'T'.charCodeAt(0));
  view.setUint16(12, 0, true);

  let off = headerSize;

  // Definition: local 0 -> global 20 (record)
  view.setUint8(off++, 0x40); // def msg, local 0
  view.setUint8(off++, 0); // reserved
  view.setUint8(off++, 0); // little-endian
  view.setUint16(off, 20, true);
  off += 2;
  view.setUint8(off++, 4); // 4 fields
  // field 253: timestamp (uint32, size 4, baseType 0x86)
  view.setUint8(off++, 253);
  view.setUint8(off++, 4);
  view.setUint8(off++, 0x86);
  // field 3: heart_rate (uint8, size 1, baseType 0x02)
  view.setUint8(off++, 3);
  view.setUint8(off++, 1);
  view.setUint8(off++, 0x02);
  // field 7: power (uint16, size 2, baseType 0x84)
  view.setUint8(off++, 7);
  view.setUint8(off++, 2);
  view.setUint8(off++, 0x84);
  // field 5: distance (uint32, size 4, baseType 0x86)
  view.setUint8(off++, 5);
  view.setUint8(off++, 4);
  view.setUint8(off++, 0x86);

  const baseTs = 1_100_000_000;
  let distCm = 0;

  for (let s = 0; s < numSeconds; s++) {
    let power = 185;
    let hr = 140;
    if (s >= 600 && s < 1200) {
      power = 255 + Math.round(Math.sin(s / 15) * 8);
      hr = 162 + Math.round(((s - 600) / 600) * 8);
    } else if (s >= 1200 && s < 1500) {
      power = 160;
      hr = 144;
    } else if (s >= 1500 && s < 2100) {
      power = 260 + Math.round(Math.sin(s / 15) * 10);
      hr = 165 + Math.round(((s - 1500) / 600) * 9);
    } else if (s >= 2100) {
      power = 155;
      hr = 138;
    }
    distCm += Math.round((power / 25) * 100); // ~7-10 m/s

    view.setUint8(off++, 0x00); // data msg, local 0
    view.setUint32(off, baseTs + s, true);
    off += 4;
    view.setUint8(off++, hr);
    view.setUint16(off, power, true);
    off += 2;
    view.setUint32(off, distCm, true);
    off += 4;
  }

  // Definition: local 1 -> global 18 (session)
  view.setUint8(off++, 0x41); // def msg, local 1
  view.setUint8(off++, 0);
  view.setUint8(off++, 0);
  view.setUint16(off, 18, true);
  off += 2;
  view.setUint8(off++, 3);
  view.setUint8(off++, 5); // sport
  view.setUint8(off++, 1);
  view.setUint8(off++, 0x00);
  view.setUint8(off++, 8); // total_timer_time
  view.setUint8(off++, 4);
  view.setUint8(off++, 0x86);
  view.setUint8(off++, 11); // total_calories
  view.setUint8(off++, 2);
  view.setUint8(off++, 0x84);

  // Session data
  view.setUint8(off++, 0x01);
  view.setUint8(off++, 2); // Cycling
  view.setUint32(off, numSeconds * 1000, true);
  off += 4;
  view.setUint16(off, 585, true);
  off += 2;

  return buffer;
}
