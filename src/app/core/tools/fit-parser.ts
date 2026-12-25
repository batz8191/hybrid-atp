/**
 * Pure-TypeScript Garmin FIT binary protocol parser & endurance workout metrics analyzer.
 * Supports normal & compressed-timestamp data records, little/big endian, and developer fields.
 */

export interface FitAnalysisResult {
  fileName: string;
  sport: string;
  recordCount: number;
  durationSeconds: number;
  distanceMeters: number;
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

interface FitRecordSample {
  timestamp?: number;
  power?: number;
  heartRate?: number;
  distance?: number;
}

interface FitSessionSummary {
  sport?: number;
  totalTimerTime?: number;
  totalElapsedTime?: number;
  totalDistance?: number;
  totalCalories?: number;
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
  const records: FitRecordSample[] = [];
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
    const sample: FitRecordSample = compressedTs !== undefined ? { timestamp: compressedTs } : {};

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
        }
      } else if (isSessionMsg) {
        const val = readFieldValue(view, offset, f.size, f.baseType, def.littleEndian);
        if (val !== null) {
          if (f.num === 5) session.sport = val;
          else if (f.num === 7) session.totalElapsedTime = val / 1000;
          else if (f.num === 8) session.totalTimerTime = val / 1000;
          else if (f.num === 9) session.totalDistance = val / 100;
          else if (f.num === 11) session.totalCalories = val;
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

function computeFitMetrics(
  records: readonly FitRecordSample[],
  session: FitSessionSummary,
  fileName: string,
  ftpWatts: number,
  thresholdHrBpm: number,
): FitAnalysisResult {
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
  };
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
