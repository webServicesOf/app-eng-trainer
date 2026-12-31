/** 음높이를 바꾸지 않고 길이만 바꾼다 (WSOLA).
 *  조각(frame)을 rate배 간격으로 읽어 같은 간격으로 이어 붙이되, 앞 조각과 파형이 가장 잘 맞는 자리를 찾아 겹친다.
 *  결과 길이 = round(입력 길이 / rate). 채널마다 같은 자리를 써서 스테레오가 어긋나지 않는다. */
export function timeStretch(channels: Float32Array[], sampleRate: number, rate: number): Float32Array[] {
  const inLen = channels[0]?.length ?? 0;
  const outLen = Math.round(inLen / rate);
  const hop = Math.round(sampleRate * 0.015); // 겹치는 길이 = 조각의 절반
  if (rate === 1 || inLen < hop * 4) return channels.map((c) => c.slice());

  const seek = Math.round(sampleRate * 0.008); // 앞뒤로 찾는 범위 (낮은 목소리 한 주기의 절반 이상)
  const step = Math.max(1, Math.round(sampleRate / 8000)); // 비교는 성기게 — 속도용
  const ref = channels[0];
  const out = channels.map(() => new Float32Array(outLen));
  const fade = Float32Array.from({ length: hop }, (_, i) => 0.5 - 0.5 * Math.cos((Math.PI * (i + 0.5)) / hop));
  const at = (c: Float32Array, i: number) => (i >= 0 && i < inLen ? c[i] : 0);

  const similarity = (a: number, b: number, stride: number): number => {
    let dot = 0;
    let energy = 1e-9;
    for (let i = 0; i < hop; i += stride) {
      const y = at(ref, b + i);
      dot += at(ref, a + i) * y;
      energy += y * y;
    }
    return dot / Math.sqrt(energy);
  };

  out.forEach((o, ch) => o.set(channels[ch].subarray(0, Math.min(hop, outLen))));
  let prev = 0; // 앞 조각이 시작한 입력 위치
  for (let pos = hop; pos < outLen; pos += hop) {
    const natural = prev + hop; // 앞 조각이 끊기지 않고 이어졌을 자리
    const target = Math.round(pos * rate);
    let best = target;
    let bestScore = -Infinity;
    for (let d = -seek; d <= seek; d += step) {
      const s = similarity(natural, target + d, step);
      if (s > bestScore) { bestScore = s; best = target + d; }
    }
    const coarse = best;
    for (let c = coarse - step + 1; c < coarse + step; c++) {
      const s = similarity(natural, c, 1);
      if (c === coarse - step + 1 || s > bestScore) { bestScore = s; best = c; }
    }
    for (let ch = 0; ch < channels.length; ch++) {
      const c = channels[ch];
      const n = Math.min(hop, outLen - pos);
      for (let i = 0; i < n; i++) {
        out[ch][pos + i] = at(c, natural + i) * (1 - fade[i]) + at(c, best + i) * fade[i];
      }
    }
    prev = best;
  }
  return out;
}
