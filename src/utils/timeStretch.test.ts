import { timeStretch } from './timeStretch';

const SR = 16000;
const tone = (hz: number, sec: number) => Float32Array.from({ length: SR * sec }, (_, i) => Math.sin((2 * Math.PI * hz * i) / SR));
const crossings = (x: Float32Array) => { let n = 0; for (let i = 1; i < x.length; i++) if (x[i - 1] < 0 && x[i] >= 0) n++; return n; };

describe('timeStretch', () => {
  test.each([0.5, 0.8, 1.2, 1.5, 2, 3])('%s배: 길이는 배속만큼, 음높이는 그대로', (rate) => {
    const [out] = timeStretch([tone(120, 2)], SR, rate);
    expect(out.length).toBe(Math.round((SR * 2) / rate));
    const hz = crossings(out) / (out.length / SR);
    expect(Math.abs(hz - 120)).toBeLessThan(5);
  });

  test('소리의 자리가 배속에 맞게 옮겨진다 (단어 하이라이트 근거)', () => {
    const x = new Float32Array(SR * 2);
    x.set(tone(200, 0.2), SR); // 1.0초에 시작하는 소리
    const [out] = timeStretch([x], SR, 1.5);
    const at = out.findIndex((v) => Math.abs(v) > 0.3) / SR;
    expect(Math.abs(at - 1 / 1.5)).toBeLessThan(0.03);
  });

  test('채널 길이가 같고, 빈 입력과 아주 짧은 입력에서도 멈추지 않는다', () => {
    const [l, r] = timeStretch([tone(120, 1), tone(240, 1)], SR, 1.3);
    expect(l.length).toBe(r.length);
    expect(timeStretch([new Float32Array(0)], SR, 1.3)[0].length).toBe(0);
    expect(timeStretch([new Float32Array(10)], SR, 1.3)[0].length).toBe(10);
  });
});
