/**
 * Шумоподавление для голосового режима: браузерные ограничения микрофона,
 * полосовой фильтр (85 Гц – 7.4 кГц) и мягкий шумовой затвор с адаптацией
 * к фону. Затвор закрывает тихие и «неречевые» кадры до отправки в модель,
 * а порог речи подстраивается под шум помещения, чтобы не реагировать
 * на вентилятор, клавиатуру и другие посторонние шумы.
 */
export interface NoiseGate {
  /** Текущий коэффициент усиления кадра: 1 — кадр проходит без изменений. */
  gain: number;
  /** Уровень фона помещения (среднеквадратичная громкость тишины). */
  floor: number;
}

export interface MicDenoiseConstraints extends MediaTrackConstraints {
  noiseSuppression?: boolean | ConstrainBooleanParameters;
  echoCancellation?: boolean | ConstrainBooleanParameters;
  autoGainControl?: boolean | ConstrainBooleanParameters;
}

export function createNoiseGate(floor = 0.008): NoiseGate {
  return { gain: 1, floor };
}

/** Ограничения микрофона для getUserMedia: чем сильнее давится фон, тем чище звук. */
export function micDenoiseConstraints(denoise = true): MicDenoiseConstraints {
  if (!denoise) {
    return {
      channelCount: 1,
      echoCancellation: true,
      noiseSuppression: false,
      autoGainControl: true
    };
  }
  return {
    channelCount: 1,
    echoCancellation: true,
    noiseSuppression: true,
    autoGainControl: true,
    // Chrome/Edge поддерживают изоляцию голоса — она дополнительно отсекает фоновые шумы.
    voiceIsolation: true
  } as MicDenoiseConstraints;
}

/** Порог речи: растёт вместе с фоном, но не выходит за разумные пределы. */
export function vadThreshold(floor: number, barge = false): number {
  // В перебивании порог чуть выше обычного (лишнее эхо отсеет текстовая проверка),
  // но не задирается выше 0.06 — иначе голос человека в шумной комнате не пробивает порог.
  const lo = barge ? 0.022 : 0.013;
  const hi = 0.06;
  return Math.max(lo, Math.min(hi, floor * (barge ? 4.5 : 3.2)));
}

/** Целевое усиление затвора для кадра с громкостью rms при пороге threshold. */
export function noiseGateTarget(rms: number, threshold: number): number {
  const t = Math.max(0.004, threshold);
  if (rms >= t) return 1;
  const ratio = rms / t;
  // В тишине кадр почти полностью гасится, у самой границы порога — мягко приоткрывается.
  if (ratio <= 0.55) return 0.04;
  return 0.04 + 0.66 * ((ratio - 0.55) / 0.45);
}

/**
 * Применить шумовой затвор к кадру на месте (rms считается по исходному кадру,
 * чтобы громкая речь не гасилась собственной огибающей). Открывается быстро,
 * закрывается плавно — без щелчков и «дыхания» фона.
 */
export function applyNoiseGate(
  frame: Float32Array,
  rms: number,
  threshold: number,
  state: NoiseGate
): number {
  const target = noiseGateTarget(rms, threshold);
  const k = target > state.gain ? 0.6 : 0.13;
  state.gain += (target - state.gain) * k;
  if (state.gain >= 0.995) return state.gain;
  for (let i = 0; i < frame.length; i++) frame[i] *= state.gain;
  return state.gain;
}

/** Медленно отслеживать фон помещения по тихим кадрам (только вне речи). */
export function adaptFloor(state: NoiseGate, rms: number, threshold: number): void {
  if (rms > threshold) return;
  // Если стало тише — подстраиваемся быстрее; если шумнее — медленно, чтобы не «съесть» речь.
  const k = rms < state.floor ? 0.08 : 0.012;
  state.floor += (rms - state.floor) * k;
  if (state.floor < 0.002) state.floor = 0.002;
  if (state.floor > 0.05) state.floor = 0.05;
}
