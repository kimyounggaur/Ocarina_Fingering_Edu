# -*- coding: utf-8 -*-
"""렌더된 오카리나 합성음(WAV)을 엔진 소스와 별개로 분석해 수치로 검증한다.

  node render_audio.mjs     실제 엔진(Chromium Web Audio)을 오프라인 렌더 -> out/audio/*.wav + manifest.json
  python verify_audio.py    이 스크립트: WAV만 읽고 측정한다 (엔진 코드는 보지 않는다)

검사 항목
  A 음정·스펙트럼  음정 오차, 배음(H2~H6), 숨소리 대 음 비율(NTR)
  B 시간 구조      어택, 오버슈트, 지속 구간 출렁임, 끝 무음, 피크, 클릭
  C 음량 균일      K-가중 라우드니스(ITU-R BS.1770) 편차
  D 지속음(홀드)   비브라토 속도·깊이, 드리프트, 안정도, 릴리즈
  E 레가토         글라이드 시간, 레벨 딥, 클릭, 재발음(칩프) 구분, 끊은 음의 잔향
  F 반복 변주      같은 음을 되풀이해도 기계적으로 똑같지 않은가
  G 샘플레이트     44.1 / 48 / 96 kHz에서 같은 소리인가
  H 음색 옵션      밝게 / 따뜻하게 / 비브라토 끔 / 길이 / 442 Hz
  I 선율           '환희의 송가'를 이어서 / 끊어서: 클릭 없음, 연결·분리 확인
  J 기준선 비교    예전 소리(사인파+옥타브), Fable5 프로토타입 합성음

기준값은 오카리나의 물리적 특성(헬름홀츠 공명기: 거의 순음, 약한 배음, 숨소리)과 UI 사용성(어택·음량 균일)에서
정한 설계 목표다. 실제 오카리나 녹음과 대조한 값이 아니므로 최종 판단은 귀로 한다.

옵션
  --dir out/audio    렌더 폴더
  --calibrate        음량 보정표(LOUDNESS_TRIM_DB)를 계산해 출력하고 끝낸다
  --target -20       보정 목표 라우드니스(LUFS)
  --figure PATH      개요 그림 저장 (matplotlib)
"""
import argparse
import json
import math
import re
import sys
from pathlib import Path

import numpy as np
from scipy import ndimage, signal
from scipy.io import wavfile

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")

ROOT = Path(__file__).resolve().parent
DURATIONS = {"short": 0.7, "normal": 1.35, "long": 3.0}
TARGET_LUFS = -20.0
NOTE_NAMES = ["A4", "A#4", "B4", "C5", "C#5", "D5", "D#5", "E5", "F5", "F#5",
              "G5", "G#5", "A5", "A#5", "B5", "C6", "C#6", "D6", "D#6", "E6"]

# 클릭 검출기: 고역(HP)의 순간 스파이크. 절대 하한과 주변 대비 배율을 둘 다 넘어야 클릭으로 센다.
#   숨소리가 있는 렌더: 7 kHz HP, 하한 1.5e-4 (숨소리 고역이 바닥을 만들므로 둔감하다. 칩프 구간은 제외)
#   톤만 렌더(숨소리 끔): 10 kHz HP, 하한 2e-4 (바닥이 -140 dBFS급이라 훨씬 민감하다. 제외 구간 없음)
CLICK_ABS = 1.5e-4
CLICK_RATIO = 10.0
TONE_HP = 10000.0
TONE_ABS = 2e-4


# ---------------------------------------------------------------------------------------------
# 기본 도구
# ---------------------------------------------------------------------------------------------
def db(x):
    return 20.0 * np.log10(np.maximum(x, 1e-12))


def p_db(x):
    return 10.0 * np.log10(np.maximum(x, 1e-24))


def cents(f, ref):
    with np.errstate(all="ignore"):
        return 1200.0 * np.log2(np.maximum(np.asarray(f, dtype=float), 1e-3) / ref)


def midi_freq(midi, tuning=440.0):
    return tuning * 2.0 ** ((midi - 69) / 12.0)


def seg(x, fs, t0, t1):
    return x[max(0, int(round(t0 * fs))): max(0, int(round(t1 * fs)))]


def kweight(x, fs):
    """ITU-R BS.1770-4 K-가중 필터(고역 셸프 + RLB 하이패스). 표준의 아날로그 원형에서 임의 샘플레이트용 계수를 유도한다."""
    g, q, fc = 3.999843853973347, 0.7071752369554196, 1681.974450955533
    k = math.tan(math.pi * fc / fs)
    vh = 10 ** (g / 20)
    vb = vh ** 0.4996667741545416
    a0 = 1 + k / q + k * k
    b1 = [(vh + vb * k / q + k * k) / a0, 2 * (k * k - vh) / a0, (vh - vb * k / q + k * k) / a0]
    a1 = [1, 2 * (k * k - 1) / a0, (1 - k / q + k * k) / a0]
    fc2, q2 = 38.13547087602444, 0.5003270373238773
    k2 = math.tan(math.pi * fc2 / fs)
    a0 = 1 + k2 / q2 + k2 * k2
    b2 = [1, -2, 1]
    a2 = [1, 2 * (k2 * k2 - 1) / a0, (1 - k2 / q2 + k2 * k2) / a0]
    return signal.lfilter(b2, a2, signal.lfilter(b1, a1, x))


class Audio:
    def __init__(self, job, directory):
        fs, data = wavfile.read(directory / job["file"])
        if data.ndim == 1:
            data = np.stack([data, data], axis=1)
        data = data.astype(np.float64)
        self.job, self.fs = job, fs
        self.left, self.right = data[:, 0], data[:, 1]
        self.mid = 0.5 * (self.left + self.right)
        self.onset = float(job["onset"])
        self._k = None

    @property
    def seconds(self):
        return len(self.mid) / self.fs

    def lufs(self, t0, t1):
        if self._k is None:
            self._k = (kweight(self.left, self.fs), kweight(self.right, self.fs))
        ms = sum(float(np.mean(seg(k, self.fs, t0, t1) ** 2)) for k in self._k)
        return -0.691 + 10.0 * math.log10(max(ms, 1e-20))

    def peak_db(self):
        return float(db(max(np.abs(self.left).max(), np.abs(self.right).max())))

    def tail_db(self, seconds=0.1):
        n = int(seconds * self.fs)
        return float(db(np.sqrt(np.mean(self.mid[-n:] ** 2))))


def band_track(x, fs, lo, hi, smooth_ms=3.0):
    """대역 통과 후 힐베르트 변환: (포락선, 순간 주파수 Hz)."""
    hi = min(hi, 0.45 * fs)
    sos = signal.butter(4, [lo, hi], btype="bandpass", fs=fs, output="sos")
    z = signal.hilbert(signal.sosfiltfilt(sos, x))
    env = np.abs(z)
    inst = np.gradient(np.unwrap(np.angle(z))) * fs / (2 * np.pi)
    k = max(1, int(smooth_ms * 1e-3 * fs))
    if k > 1:
        kernel = np.ones(k) / k
        env = np.convolve(env, kernel, mode="same")
        inst = np.convolve(inst, kernel, mode="same")
    return env, inst


def hf_envelope(x, fs, lo=2000.0, hi=8000.0, ms=5.0):
    """2~8 kHz 대역(칩프·숨소리) 실효값 포락선."""
    sos = signal.butter(4, [lo, min(hi, 0.45 * fs)], btype="bandpass", fs=fs, output="sos")
    y = signal.sosfiltfilt(sos, x)
    return np.sqrt(np.maximum(ndimage.uniform_filter1d(y * y, size=max(3, int(ms * 1e-3 * fs)), mode="nearest"), 0.0))


def spectrum(x, fs, f0, t0, t1, width=0.03, fmax=12000.0):
    """지속 구간의 배음(H1 대비 dB)과 NTR(배음 밖 에너지 대 H1), 스펙트럼 중심."""
    s = seg(x, fs, t0, t1)
    n = len(s)
    w = np.hanning(n)
    nfft = 1 << int(math.ceil(math.log2(n * 4)))
    power = np.abs(np.fft.rfft(s * w, nfft)) ** 2
    freqs = np.fft.rfftfreq(nfft, 1 / fs)

    def band(lo, hi):
        return power[(freqs >= lo) & (freqs <= hi)].sum()

    h = [band(k * f0 * (1 - width), k * f0 * (1 + width)) for k in range(1, 9)]
    mask = (freqs >= 150) & (freqs <= fmax)
    for k in range(1, int(fmax / f0) + 1):
        mask &= ~((freqs >= k * f0 * (1 - width)) & (freqs <= k * f0 * (1 + width)))
    sel = (freqs >= 100) & (freqs <= fmax)
    return {
        "harm": [float(p_db(hk / h[0])) for hk in h],  # 인덱스 0 = H1(0 dB)
        "ntr": float(p_db(power[mask].sum() / h[0])),
        "centroid": float((freqs[sel] * power[sel]).sum() / power[sel].sum()),
    }


def find_clicks(x, fs, ignore=(), hp=7000.0, floor=None):
    """고역(hp 이상)의 순간 스파이크 = 클릭. ignore: 의도된 숨소리 버스트(칩프) 구간 [(t0, t1), ...]."""
    floor = CLICK_ABS if floor is None else floor
    sos = signal.butter(6, hp, btype="highpass", fs=fs, output="sos")
    y = np.abs(signal.sosfiltfilt(sos, x))
    ref = ndimage.uniform_filter1d(y, size=max(3, int(0.02 * fs)), mode="nearest")
    hit = y > np.maximum(floor, CLICK_RATIO * ref)
    for a, b in ignore:
        hit[max(0, int(a * fs)): max(0, int(b * fs))] = False
    found = []
    for i in np.flatnonzero(hit):
        if not found or i - found[-1][1] > int(0.005 * fs):
            found.append([i, i])
        else:
            found[-1][1] = i
    return [(a / fs, float(y[a: b + 1].max())) for a, b in found], float(y.max())


def onset_zones(times, before=0.005, after=0.045):
    return [(t - before, t + after) for t in times]


def smooth(x, fs, ms):
    return ndimage.uniform_filter1d(x, size=max(1, int(ms * 1e-3 * fs)), mode="nearest")


# ---------------------------------------------------------------------------------------------
# 한 음 측정
# ---------------------------------------------------------------------------------------------
def sustain_window(sustain):
    return (0.6, min(1.3, sustain - 0.05)) if sustain >= 1.0 else (0.3, sustain - 0.05)


def measure_note(a, midi, tuning=440.0, sustain=DURATIONS["normal"], onset=None):
    fs = a.fs
    on = a.onset if onset is None else onset
    f0 = midi_freq(midi, tuning)
    w0, w1 = (on + o for o in sustain_window(sustain))
    env, inst = band_track(a.mid, fs, f0 * 0.8, f0 * 1.25)
    spec = spectrum(a.mid, fs, f0, w0, w1)

    ref = float(np.median(seg(env, fs, on + 0.2, on + min(0.5, sustain - 0.1))))  # 어택·디케이 이후의 지속 레벨
    pre = max(0, int((on - 0.02) * fs))
    after = env[pre:]
    i10 = int(np.argmax(after >= 0.1 * ref))
    i90 = int(np.argmax(after >= 0.9 * ref))
    peak = float(seg(env, fs, on, on + 0.2).max())  # attack and early decay; later crests are vibrato, not overshoot

    env_db = db(smooth(env, fs, 10.0))
    win_db = seg(env_db, fs, w0, w1)
    hf = hf_envelope(a.mid, fs)
    hf_peak = float(seg(hf, fs, on - 0.005, on + 0.08).max())
    hf_sus = float(np.median(seg(hf, fs, w0, w1)))
    tone_rms = ref / math.sqrt(2)

    return {
        "midi": midi,
        "f0": f0,
        "pitch_err": float(np.mean(cents(seg(inst, fs, w0, w1), f0))),
        "harm": spec["harm"],
        "ntr": spec["ntr"],
        "centroid": spec["centroid"],
        "attack_ms": (i90 - i10) / fs * 1000.0,
        "start_ms": (pre + i10) / fs * 1000.0 - on * 1000.0,
        "overshoot": float(db(peak / ref)),
        "wobble": float(win_db.max() - win_db.min()),
        "lufs": a.lufs(w0, w1),
        "peak_db": a.peak_db(),
        "tail_db": a.tail_db(),
        "chiff_db": float(db(hf_peak / tone_rms)),
        "chiff_over_sustain": float(db(hf_peak / max(hf_sus, 1e-9))),
        "tone_amp": ref,
    }


def end_of_note(a, onset, ref_level, threshold_db=-20.0):
    """어택 후 포락선이 지속 레벨보다 threshold_db 낮아질 때까지의 시간(초)."""
    env, _ = band_track(a.mid, a.fs, 150.0, 6000.0, smooth_ms=5.0)
    env_db = db(env)
    start = int((onset + 0.3) * a.fs)
    below = np.flatnonzero(env_db[start:] < ref_level + threshold_db)
    return (start + below[0]) / a.fs - onset if len(below) else float("nan")


# ---------------------------------------------------------------------------------------------
# 검증 본체
# ---------------------------------------------------------------------------------------------
class Report:
    def __init__(self):
        self.rows = []
        self.metrics = {}

    def section(self, title):
        print(f"\n■ {title}")

    def check(self, name, ok, detail):
        self.rows.append((name, bool(ok), detail))
        print(f"  {'✔' if ok else '✘'} {name} — {detail}")

    def note(self, text):
        print(f"    {text}")


class Context:
    def __init__(self, directory):
        self.dir = directory
        self.manifest = json.loads((directory / "manifest.json").read_text(encoding="utf-8"))
        self.jobs = {job["id"]: job for job in self.manifest["jobs"]}
        self._cache = {}

    def audio(self, job_id):
        if job_id not in self._cache:
            self._cache[job_id] = Audio(self.jobs[job_id], self.dir)
        return self._cache[job_id]

    def group(self, name):
        return [job for job in self.manifest["jobs"] if job["group"] == name]

    def has(self, *ids):
        return all(i in self.jobs for i in ids)


def note_jobs(ctx):
    return sorted(ctx.group("notes"), key=lambda job: job["events"][0]["midi"])


# --- A, B, C ----------------------------------------------------------------------------------
def check_notes(rep, ctx, target):
    jobs = note_jobs(ctx)
    if len(jobs) < 20:
        rep.section("A·B·C 20음 개별 측정 (건너뜀: notes 그룹 없음)")
        return
    rep.section("A·B·C 20음 개별 측정 (표준 길이, 균형 음색, 48 kHz)")
    rows = []
    for job in jobs:
        a = ctx.audio(job["id"])
        midi = job["events"][0]["midi"]
        clicks, _ = find_clicks(a.mid, a.fs, onset_zones([e["t"] for e in job["events"]]))
        m = measure_note(a, midi)
        m["clicks"] = len(clicks)
        m["name"] = NOTE_NAMES[midi - 69]
        rows.append(m)
    rep.metrics["notes"] = rows

    print("    음    오차c   H2    H3   H4-6max  NTR   어택ms 오버슈트 출렁임 라우드니스 피크   칩프  클릭")
    for m in rows:
        print(f"    {m['name']:<4} {m['pitch_err']:+5.2f} {m['harm'][1]:6.1f} {m['harm'][2]:6.1f} {max(m['harm'][3:6]):7.1f}"
              f" {m['ntr']:6.1f} {m['attack_ms']:6.1f} {m['overshoot']:7.2f} {m['wobble']:7.2f} {m['lufs']:8.2f} "
              f"{m['peak_db']:6.1f} {m['chiff_over_sustain']:5.1f} {m['clicks']:4d}")

    worst = lambda key, fn=max: fn(rows, key=key)
    w = worst(lambda m: abs(m["pitch_err"]))
    rep.check("A1 음정 오차", abs(w["pitch_err"]) <= 2.5, f"최대 {abs(w['pitch_err']):.2f} cents ({w['name']}), 기준 ≤ 2.5")
    h2, h3 = worst(lambda m: m["harm"][1]), worst(lambda m: m["harm"][2])
    h46 = worst(lambda m: max(m["harm"][3:6]))
    rep.check("A2 배음이 약하다(헬름홀츠 공명기)", h2["harm"][1] <= -20 and h3["harm"][2] <= -24 and max(h46["harm"][3:6]) <= -34,
              f"H2 최대 {h2['harm'][1]:.1f} dB ({h2['name']}), H3 {h3['harm'][2]:.1f}, H4~H6 {max(h46['harm'][3:6]):.1f} (기준 ≤ -20/-24/-34)")
    lo = min(rows, key=lambda m: m["harm"][1])
    rep.check("A3 그렇다고 순음은 아니다", lo["harm"][1] >= -52, f"H2 최소 {lo['harm'][1]:.1f} dB ({lo['name']}), 기준 ≥ -52")
    nlo, nhi = min(rows, key=lambda m: m["ntr"]), max(rows, key=lambda m: m["ntr"])
    rep.check("A4 숨소리 비율(NTR)", -45 <= nlo["ntr"] and nhi["ntr"] <= -20,
              f"{nlo['ntr']:.1f} ({nlo['name']}) ~ {nhi['ntr']:.1f} dB ({nhi['name']}), 기준 -45 ~ -20")

    alo, ahi = min(rows, key=lambda m: m["attack_ms"]), max(rows, key=lambda m: m["attack_ms"])
    rep.check("B1 어택 10~90%", alo["attack_ms"] >= 10 and ahi["attack_ms"] <= 80,
              f"{alo['attack_ms']:.1f} ({alo['name']}) ~ {ahi['attack_ms']:.1f} ms ({ahi['name']}), 기준 10~80")
    o = worst(lambda m: m["overshoot"])
    rep.check("B2 오버슈트", o["overshoot"] <= 2.0, f"최대 {o['overshoot']:.2f} dB ({o['name']}), 기준 ≤ 2")
    wb = worst(lambda m: m["wobble"])
    rep.check("B3 지속 구간 출렁임(p-p)", wb["wobble"] <= 2.0, f"최대 {wb['wobble']:.2f} dB ({wb['name']}), 기준 ≤ 2")
    t = worst(lambda m: m["tail_db"])
    rep.check("B4 끝 무음", t["tail_db"] <= -75, f"마지막 100 ms 최대 {t['tail_db']:.1f} dBFS, 기준 ≤ -75")
    p = worst(lambda m: m["peak_db"])
    rep.check("B5 피크 여유", p["peak_db"] <= -3, f"최대 {p['peak_db']:.1f} dBFS ({p['name']}), 기준 ≤ -3")
    c = sum(m["clicks"] for m in rows)
    rep.check("B6 클릭", c == 0, f"7 kHz 이상 스파이크 {c}건 (칩프 구간 제외)")

    lufs = [m["lufs"] for m in rows]
    spread, mean = max(lufs) - min(lufs), float(np.mean(lufs))
    rep.check("C1 음량 균일", spread <= 1.0, f"K-가중 라우드니스 {min(lufs):.2f} ~ {max(lufs):.2f} LUFS, 편차 {spread:.2f} LU (기준 ≤ 1)"
              + ("" if spread <= 1.0 else "  → python verify_audio.py --calibrate"))
    rep.check("C2 목표 음량", abs(mean - target) <= 0.5, f"평균 {mean:.2f} LUFS, 목표 {target:.1f} ±0.5")


# --- D ----------------------------------------------------------------------------------------
def vibrato_analysis(a, midi, on, t0, t1, pad_left=0.3, pad_right=0.3):
    """t0..t1 and the paddings must lie inside the sustained tone (the pitch of the release is meaningless)."""
    fs = a.fs
    f0 = midi_freq(midi)
    env, inst = band_track(a.mid, fs, f0 * 0.8, f0 * 1.25)
    c = cents(inst, f0)
    full = seg(c, fs, t0 - pad_left, t1 + pad_right)
    low = signal.sosfiltfilt(signal.butter(4, 2.5, btype="lowpass", fs=fs, output="sos"), full)
    vib = signal.sosfiltfilt(signal.butter(2, [3.0, 9.0], btype="bandpass", fs=fs, output="sos"), full)
    cut = slice(int(pad_left * fs), len(full) - int(pad_right * fs))
    vib, drift = vib[cut], low[cut]
    n = len(vib)
    nfft = 1 << 17
    spec = np.abs(np.fft.rfft(vib * np.hanning(n), nfft))
    freqs = np.fft.rfftfreq(nfft, 1 / fs)
    band = (freqs >= 3.0) & (freqs <= 9.0)
    k = int(np.flatnonzero(band)[np.argmax(spec[band])])
    ya, yb, yc = np.log(spec[k - 1: k + 2] + 1e-18)
    shift = 0.5 * (ya - yc) / (ya - 2 * yb + yc)
    rate = float(freqs[k] + shift * (freqs[1] - freqs[0]))
    depth = float(2 * spec[k] / np.hanning(n).sum())
    envs = seg(env, fs, t0 - pad_left, t1 + pad_right)
    am = signal.sosfiltfilt(signal.butter(2, [3.0, 9.0], btype="bandpass", fs=fs, output="sos"), envs / envs.mean())[cut]
    return {"rate": rate, "depth": depth, "drift_std": float(np.std(drift - drift.mean())),
            "mean_err": float(np.mean(seg(c, fs, t0, t1))), "am": float(np.sqrt(2) * np.std(am))}


def check_hold(rep, ctx):
    jobs = ctx.group("hold")
    if not jobs:
        rep.section("D 지속음(홀드) (건너뜀)")
        return
    rep.section("D 지속음(홀드): 3.6초 지속 후 noteOff")
    out = []
    for job in jobs:
        a = ctx.audio(job["id"])
        ev = job["events"][0]
        on, rel = ev["t"], ev["releaseAt"]
        t0, t1 = on + 1.0, on + 3.2
        v = vibrato_analysis(a, ev["midi"], on, t0, t1)
        env, _ = band_track(a.mid, a.fs, midi_freq(ev["midi"]) * 0.8, midi_freq(ev["midi"]) * 1.25)
        env_db = db(smooth(env, a.fs, 60.0))
        win = seg(env_db, a.fs, t0, t1)
        v["level_pp"] = float(win.max() - win.min())
        rms = np.sqrt(np.maximum(smooth(a.mid ** 2, a.fs, 10.0), 0.0))
        sus = float(np.median(seg(rms, a.fs, t0, t1)))
        after = rms[int(rel * a.fs):]
        below = np.flatnonzero(after < sus * 1e-3)
        v["t60"] = float(below[0] / a.fs) if len(below) else float("nan")
        below20 = np.flatnonzero(after < sus * 0.1)
        v["t20"] = float(below20[0] / a.fs) if len(below20) else float("nan")
        v["name"] = NOTE_NAMES[ev["midi"] - 69]
        v["clicks"] = len(find_clicks(a.mid, a.fs, onset_zones([on]))[0])
        out.append(v)
        rep.note(f"{v['name']}: 비브라토 {v['rate']:.2f} Hz / {v['depth']:.1f} cents, 진폭변조 {v['am'] * 100:.1f}%, 드리프트 σ {v['drift_std']:.2f} cents, "
                 f"레벨 p-p {v['level_pp']:.2f} dB, 평균 음정 {v['mean_err']:+.2f} cents, 릴리즈 -20 dB {v['t20'] * 1000:.0f} ms / -60 dB {v['t60'] * 1000:.0f} ms")
    rep.metrics["hold"] = out
    rep.check("D1 비브라토", all(4.5 <= v["rate"] <= 6.0 and 3.0 <= v["depth"] <= 9.0 for v in out),
              "속도 " + ", ".join(f"{v['rate']:.2f}" for v in out) + " Hz (4.5~6), 깊이 " + ", ".join(f"{v['depth']:.1f}" for v in out) + " cents (3~9)")
    rep.check("D2 드리프트", all(v["drift_std"] <= 3.5 for v in out), "σ " + ", ".join(f"{v['drift_std']:.2f}" for v in out) + " cents (기준 ≤ 3.5)")
    rep.check("D3 안정도", all(v["level_pp"] <= 3.0 and abs(v["mean_err"]) <= 3.0 for v in out),
              "레벨 p-p " + ", ".join(f"{v['level_pp']:.2f}" for v in out) + " dB (≤ 3), 평균 음정 " + ", ".join(f"{v['mean_err']:+.2f}" for v in out) + " cents (±3)")
    rep.check("D4 릴리즈", all(v["t20"] <= 0.25 and v["t60"] <= 0.85 for v in out),
              "noteOff 뒤 -20 dB까지 " + ", ".join(f"{v['t20'] * 1000:.0f}" for v in out) + " ms (≤ 250), -60 dB까지 "
              + ", ".join(f"{v['t60'] * 1000:.0f}" for v in out) + " ms (≤ 850, 방 잔향 0.6초 포함)")
    rep.check("D5 홀드 클릭", sum(v["clicks"] for v in out) == 0, f"{sum(v['clicks'] for v in out)}건")


# --- E ----------------------------------------------------------------------------------------
def glide_analysis(a, t_e, f_a, f_b):
    fs = a.fs
    lo, hi = min(f_a, f_b), max(f_a, f_b)
    env, inst = band_track(a.mid, fs, lo * 0.8, hi * 1.25, smooth_ms=4.0)
    c = cents(inst, f_a)
    # plateaus: means over about two vibrato cycles, so the vibrato does not bias them
    pre = float(np.mean(seg(c, fs, t_e - 0.45, t_e - 0.06)))
    post = float(np.mean(seg(c, fs, t_e + 0.25, t_e + 0.64)))
    prog = (c - pre) / (post - pre)
    i_e = int((t_e - 0.03) * fs)
    j = i_e + int(np.argmax(prog[i_e:] >= 0.9))
    idx = np.flatnonzero(prog[i_e: j + 1] <= 0.1)
    i = i_e + (int(idx[-1]) if len(idx) else 0)
    env_db = db(env)
    plateau = min(float(np.median(seg(env_db, fs, t_e - 0.12, t_e - 0.03))), float(np.median(seg(env_db, fs, t_e + 0.25, t_e + 0.40))))
    dip = float(seg(env_db, fs, t_e - 0.01, t_e + 0.15).min() - plateau)
    hf = hf_envelope(a.mid, fs, lo=8000.0, hi=16000.0)  # above the harmonics: only breath noise lives here
    steady = max(float(np.median(seg(hf, fs, t_e - 0.15, t_e - 0.05))), float(np.median(seg(hf, fs, t_e + 0.25, t_e + 0.45))), 1e-9)
    burst = float(db(seg(hf, fs, t_e, t_e + 0.08).max() / steady))
    return {"glide_ms": (j - i) / fs * 1000.0, "dip": dip, "burst": burst,
            "post_err": post - float(cents(f_b, f_a))}


def check_legato(rep, ctx):
    pairs = [("step_C5_D5", 72, 74), ("third_E5_G5", 76, 79), ("leap_A4_E6", 69, 88), ("leap_E6_A4", 88, 69)]
    if not ctx.has(*[f"new_slur_{k}" for k, _, _ in pairs]):
        rep.section("E 레가토 (건너뜀)")
        return
    rep.section("E 레가토: 이어 부는 음(slur)과 끊어 부는 음(tongued)")
    out = {}
    slur_ok, tongue_ok, clicks = [], [], 0
    for key, ma, mb in pairs:
        fa, fb = midi_freq(ma), midi_freq(mb)
        steps = abs(mb - ma)
        s_job, t_job = ctx.jobs[f"new_slur_{key}"], ctx.jobs[f"new_tongued_{key}"]
        sa, ta = ctx.audio(s_job["id"]), ctx.audio(t_job["id"])
        s = glide_analysis(sa, s_job["events"][1]["t"], fa, fb)
        t = glide_analysis(ta, t_job["events"][1]["t"], fa, fb)
        s_click = find_clicks(sa.mid, sa.fs, onset_zones([s_job["events"][0]["t"]]))[0]
        t_click = find_clicks(ta.mid, ta.fs, onset_zones([e["t"] for e in t_job["events"]]))[0]
        clicks += len(s_click) + len(t_click)
        limit = 40.0 if steps <= 3 else 120.0
        s["ok"] = s["glide_ms"] <= limit and s["dip"] >= -3.0 and s["burst"] <= 4.0 and abs(s["post_err"]) <= 6.0
        slur_ok.append(s["ok"])
        tongue_ok.append(t["burst"] >= 6.0)
        out[key] = {"slur": s, "tongued": t, "clicks": len(s_click) + len(t_click)}
        rep.note(f"{key:<12} slur: 글라이드 {s['glide_ms']:5.1f} ms (≤ {limit:.0f}), 딥 {s['dip']:+5.2f} dB, 칩프 {s['burst']:+5.1f} dB, 도착 오차 {s['post_err']:+5.1f} c"
                 f" | tongued: 칩프 {t['burst']:+5.1f} dB, 클릭 {len(t_click)}, slur 클릭 {len(s_click)}")
    rep.metrics["legato"] = out
    rep.check("E1 slur: 글라이드·딥·칩프 없음·도착 음정", all(slur_ok),
              "글라이드 ≤ 40 ms(2~3도) / ≤ 120 ms(도약), 딥 ≥ -3 dB, 새 칩프 ≤ +4 dB, 도착 오차 ±6 cents")
    rep.check("E2 tongued: 다시 발음하면 칩프가 생긴다", all(tongue_ok), "새 음의 칩프 버스트 ≥ +6 dB")
    rep.check("E3 레가토·재발음 클릭", clicks == 0, f"{clicks}건")

    if ctx.has("new_interrupt_C5_G5"):
        job = ctx.jobs["new_interrupt_C5_G5"]
        a = ctx.audio(job["id"])
        t_e = job["events"][1]["t"]
        fc, fg = midi_freq(72), midi_freq(79)

        def narrow(f, t0, t1):
            sos = signal.butter(4, [f * 0.97, f * 1.03], btype="bandpass", fs=a.fs, output="sos")
            return float(np.sqrt(np.mean(seg(signal.sosfiltfilt(sos, a.mid), a.fs, t0, t1) ** 2)))

        ghost_early = db(narrow(fc, t_e + 0.08, t_e + 0.16) / narrow(fg, t_e + 0.25, t_e + 0.45))
        ghost = db(narrow(fc, t_e + 0.25, t_e + 0.45) / narrow(fg, t_e + 0.25, t_e + 0.45))
        clk = len(find_clicks(a.mid, a.fs, onset_zones([e["t"] for e in job["events"]]))[0])
        rep.metrics["interrupt"] = {"ghost_early": float(ghost_early), "ghost": float(ghost), "clicks": clk}
        rep.check("E4 끊은 음이 남지 않는다", ghost <= -30 and clk == 0,
                  f"새 음 시작 0.25초 뒤 이전 음 성분 {ghost:.1f} dB (≤ -30, 방 잔향 포함), 0.08~0.16초 {ghost_early:.1f} dB, 클릭 {clk}건")


# --- F ----------------------------------------------------------------------------------------
def check_repeat(rep, ctx):
    if not ctx.has("new_repeat_C5"):
        rep.section("F 반복 변주 (건너뜀)")
        return
    rep.section("F 반복 변주: 같은 음(C5)을 6번")
    job = ctx.jobs["new_repeat_C5"]
    a = ctx.audio(job["id"])
    rows = []
    for e in job["events"]:
        m = measure_note(a, e["midi"], sustain=e["duration"], onset=e["t"])
        rows.append(m)
    att = np.array([m["attack_ms"] for m in rows])
    pk = np.array([20 * math.log10(m["tone_amp"]) for m in rows])
    pe = np.array([m["pitch_err"] for m in rows])
    ch = np.array([m["chiff_db"] for m in rows])
    rep.metrics["repeat"] = {"attack_ms": att.tolist(), "level_db": pk.tolist(), "pitch_err": pe.tolist(), "chiff_db": ch.tolist()}
    rep.note("어택 ms: " + ", ".join(f"{v:.1f}" for v in att) + " | 음정 c: " + ", ".join(f"{v:+.2f}" for v in pe)
             + " | 레벨 dB: " + ", ".join(f"{v:.2f}" for v in pk) + " | 칩프 dB: " + ", ".join(f"{v:.1f}" for v in ch))
    rep.check("F1 매번 조금씩 다르다", np.std(att) >= 0.4 and np.std(pe) >= 0.2 and (np.std(pk) >= 0.02 or np.std(ch) >= 0.2),
              f"표준편차: 어택 {np.std(att):.2f} ms (≥ 0.4), 음정 {np.std(pe):.2f} c (≥ 0.2), 레벨 {np.std(pk):.2f} dB, 칩프 {np.std(ch):.2f} dB")
    rep.check("F2 그러나 같은 음으로 들린다", np.std(pe) <= 2.0 and np.ptp(pk) <= 1.0 and np.ptp(att) <= 12.0,
              f"음정 σ {np.std(pe):.2f} c (≤ 2), 레벨 범위 {np.ptp(pk):.2f} dB (≤ 1), 어택 범위 {np.ptp(att):.1f} ms (≤ 12)")


# --- G ----------------------------------------------------------------------------------------
def check_samplerate(rep, ctx):
    names = [("A4", 69, "lowLa"), ("C5", 72, "do"), ("E6", 88, "highMi")]
    ids = [f"new_sr{sr}_{k}" for sr in (44100, 96000) for k, _, _ in names]
    if not ctx.has(*ids, *[f"new_note_{n}" for _, _, n in names]):
        rep.section("G 샘플레이트 독립 (건너뜀)")
        return
    rep.section("G 샘플레이트 독립: 44.1 / 96 kHz vs 48 kHz")
    worst = {"lufs": 0.0, "h2": 0.0, "h3": 0.0, "ntr": 0.0, "pitch": 0.0}
    for key, midi, nid in names:
        base = measure_note(ctx.audio(f"new_note_{nid}"), midi)
        for sr in (44100, 96000):
            m = measure_note(ctx.audio(f"new_sr{sr}_{key}"), midi)
            d = {"lufs": abs(m["lufs"] - base["lufs"]), "h2": abs(m["harm"][1] - base["harm"][1]), "h3": abs(m["harm"][2] - base["harm"][2]),
                 "ntr": abs(m["ntr"] - base["ntr"]), "pitch": abs(m["pitch_err"])}
            for k in worst:
                worst[k] = max(worst[k], d[k])
            rep.note(f"{key} {sr // 1000 if sr % 1000 == 0 else sr / 1000:g} kHz: 라우드니스 {m['lufs'] - base['lufs']:+.2f} LU, H2 {m['harm'][1] - base['harm'][1]:+.2f} dB, "
                     f"H3 {m['harm'][2] - base['harm'][2]:+.2f} dB, NTR {m['ntr'] - base['ntr']:+.2f} dB, 음정 {m['pitch_err']:+.2f} c")
    rep.metrics["samplerate"] = worst
    rep.check("G1 샘플레이트가 달라도 같은 소리", worst["lufs"] <= 0.5 and worst["h2"] <= 1.5 and worst["h3"] <= 2.0 and worst["ntr"] <= 3.0 and worst["pitch"] <= 2.5,
              f"최대 차이: 라우드니스 {worst['lufs']:.2f} LU (≤ 0.5), H2 {worst['h2']:.2f} dB (≤ 1.5), H3 {worst['h3']:.2f} dB (≤ 2), "
              f"NTR {worst['ntr']:.2f} dB (≤ 3), 음정 {worst['pitch']:.2f} c (≤ 2.5)")


# --- H ----------------------------------------------------------------------------------------
def check_variants(rep, ctx):
    need = [f"new_{v}_{k}" for v in ("bright", "warm", "novib", "short", "long", "a442") for k in ("C5", "A5")]
    if not ctx.has(*need):
        rep.section("H 음색 옵션 (건너뜀)")
        return
    rep.section("H 음색 옵션")
    base_id = {"C5": ("do", 72), "A5": ("la", 81)}
    res = {}
    for key, (nid, midi) in base_id.items():
        bal = measure_note(ctx.audio(f"new_note_{nid}"), midi)
        bright = measure_note(ctx.audio(f"new_bright_{key}"), midi)
        warm = measure_note(ctx.audio(f"new_warm_{key}"), midi)
        res[key] = {"balanced": bal, "bright": bright, "warm": warm}
        rep.note(f"{key} 스펙트럼 중심 Hz: 따뜻 {warm['centroid']:.0f} < 균형 {bal['centroid']:.0f} < 밝음 {bright['centroid']:.0f} | "
                 f"H2 dB: {warm['harm'][1]:.1f} / {bal['harm'][1]:.1f} / {bright['harm'][1]:.1f} | NTR dB: {warm['ntr']:.1f} / {bal['ntr']:.1f} / {bright['ntr']:.1f}")
    order = all(r["warm"]["centroid"] < r["balanced"]["centroid"] < r["bright"]["centroid"]
                and r["warm"]["harm"][1] < r["balanced"]["harm"][1] < r["bright"]["harm"][1]
                and r["bright"]["ntr"] < r["balanced"]["ntr"] < r["warm"]["ntr"] for r in res.values())
    rep.check("H1 음색 프리셋 순서", order, "따뜻함 < 균형 < 밝음 (스펙트럼 중심, H2), 숨소리는 반대 순서")
    loud = max(abs(r[v]["lufs"] - r["balanced"]["lufs"]) for r in res.values() for v in ("bright", "warm"))
    rep.check("H2 음색을 바꿔도 음량은 비슷", loud <= 1.5, f"균형 대비 최대 {loud:.2f} LU (기준 ≤ 1.5)")
    rep.metrics["voicing"] = {k: {v: {"centroid": m["centroid"], "h2": m["harm"][1], "ntr": m["ntr"], "lufs": m["lufs"]} for v, m in r.items()} for k, r in res.items()}

    nov = []
    for key, (nid, midi) in base_id.items():
        a = ctx.audio(f"new_novib_{key}")
        f0 = midi_freq(midi)
        r = vibrato_analysis(a, midi, a.onset, a.onset + 0.5, a.onset + 1.25, pad_left=0.3, pad_right=0.1)
        nov.append(r)
    rep.check("H3 비브라토 끔", all(r["depth"] <= 1.0 and r["am"] <= 0.02 for r in nov),
              "3~9 Hz 음정 흔들림 " + ", ".join(f"{r['depth']:.2f}" for r in nov) + " cents (≤ 1), 진폭 흔들림 " + ", ".join(f"{r['am'] * 100:.1f}" for r in nov) + " % (≤ 2)")

    err = []
    for key, (nid, midi) in base_id.items():
        m = measure_note(ctx.audio(f"new_a442_{key}"), midi, tuning=442.0)
        err.append((m["pitch_err"], float(np.mean(cents(m["f0"], midi_freq(midi, 440.0))))))
    rep.check("H4 기준음 442 Hz", all(abs(e[0]) <= 2.5 for e in err),
              "442 Hz 기준 오차 " + ", ".join(f"{e[0]:+.2f}" for e in err) + " cents (±2.5), 440 Hz 대비 +7.85 cents 이동")

    dur = {}
    for name in ("short", "long"):
        vals = []
        for key, (nid, midi) in base_id.items():
            a = ctx.audio(f"new_{name}_{key}")
            m = measure_note(a, midi, sustain=DURATIONS[name])
            vals.append(end_of_note(a, a.onset, 20 * math.log10(m["tone_amp"])))
        dur[name] = vals
    nor = [end_of_note(ctx.audio(f"new_note_{nid}"), 0.1, 20 * math.log10(measure_note(ctx.audio(f"new_note_{nid}"), midi)["tone_amp"])) for nid, midi in base_id.values()]
    rep.metrics["durations"] = {"short": dur["short"], "normal": nor, "long": dur["long"]}
    rep.check("H5 소리 길이 옵션", all(0.55 <= v <= 1.05 for v in dur["short"]) and all(1.2 <= v <= 1.8 for v in nor) and all(2.8 <= v <= 3.4 for v in dur["long"]),
              f"짧게 {dur['short'][0]:.2f}/{dur['short'][1]:.2f} s (0.55~1.05), 보통 {nor[0]:.2f}/{nor[1]:.2f} s (1.2~1.8), 길게 {dur['long'][0]:.2f}/{dur['long'][1]:.2f} s (2.8~3.4)")


# --- I ----------------------------------------------------------------------------------------
def melody_boundaries(job):
    out, t = [], job["events"][0]["t"]
    for i, e in enumerate(job["events"]):
        out.append((e["t"], e["midi"], i))
    return out


def check_melody(rep, ctx):
    if not ctx.has("new_melody_legato", "new_melody_tongued"):
        rep.section("I 선율 (건너뜀)")
        return
    rep.section("I 선율: '환희의 송가' 첫 4마디 (이어서 / 끊어서)")
    res = {}
    for name in ("legato", "tongued"):
        job = ctx.jobs[f"new_melody_{name}"]
        a = ctx.audio(job["id"])
        ev = job["events"]
        env, _ = band_track(a.mid, a.fs, 300.0, 2000.0, smooth_ms=4.0)
        env_db = db(env)
        dips = []
        for i in range(1, len(ev)):
            t = ev[i]["t"]
            before = float(np.median(seg(env_db, a.fs, t - 0.15, t - 0.03)))
            after = float(np.median(seg(env_db, a.fs, t + 0.18, t + 0.28)))
            low_point = float(seg(env_db, a.fs, t - 0.02, t + 0.12).min())
            # slurs are judged against the quieter side (strict), separations against the louder side (strict)
            dips.append({"t": t, "same": ev[i]["midi"] == ev[i - 1]["midi"], "dip": low_point - min(before, after), "gap": low_point - max(before, after)})
        # 이어 부는 경계는 클릭 검사에서 칩프 구간을 빼지 않는다 (새로 발음하는 음만 뺀다)
        tonguing = [ev[0]["t"]] + [ev[i]["t"] for i in range(1, len(ev)) if name == "tongued" or ev[i]["midi"] == ev[i - 1]["midi"]]
        clicks, _ = find_clicks(a.mid, a.fs, onset_zones(tonguing))
        res[name] = {"dips": dips, "clicks": len(clicks)}
    rep.metrics["melody"] = res
    leg = res["legato"]["dips"]
    slurs = [d["dip"] for d in leg if not d["same"]]
    tong = [d["gap"] for d in res["tongued"]["dips"]]
    same = [d["gap"] for d in leg if d["same"]]
    rep.note(f"이어서: 음이 바뀌는 경계 딥 {min(slurs):+.2f} ~ {max(slurs):+.2f} dB ({len(slurs)}곳), 같은 음 반복 경계 {min(same):+.1f} ~ {max(same):+.1f} dB ({len(same)}곳)")
    rep.note(f"끊어서: 모든 경계 딥 {min(tong):+.1f} ~ {max(tong):+.1f} dB ({len(tong)}곳)")
    rep.check("I1 이어 부는 선율이 이어진다", min(slurs) >= -3.0, f"음이 바뀌는 경계 최대 딥 {min(slurs):+.2f} dB (기준 ≥ -3)")
    rep.check("I2 같은 음은 다시 발음한다", max(same) <= -6.0, f"같은 음 반복 경계 딥 최대 {max(same):+.1f} dB (기준 ≤ -6)")
    rep.check("I3 끊어 부는 선율은 분리된다", max(tong) <= -10.0, f"경계 딥 최대 {max(tong):+.1f} dB (기준 ≤ -10)")
    rep.check("I4 선율 클릭", res["legato"]["clicks"] == 0 and res["tongued"]["clicks"] == 0, f"이어서 {res['legato']['clicks']}건, 끊어서 {res['tongued']['clicks']}건")


# --- J ----------------------------------------------------------------------------------------
def decay_metrics(a, midi, onset):
    fs = a.fs
    f0 = midi_freq(midi)
    env, _ = band_track(a.mid, fs, f0 * 0.8, f0 * 1.25)
    peak = float(seg(env, fs, onset, onset + 1.5).max())
    ip = int(onset * fs) + int(np.argmax(seg(env, fs, onset, onset + 1.5)))
    pre = max(0, int((onset - 0.02) * fs))
    i10 = pre + int(np.argmax(env[pre:] >= 0.1 * peak))
    i90 = pre + int(np.argmax(env[pre:] >= 0.9 * peak))
    below = np.flatnonzero(db(env[ip:]) < db(peak) - 20.0)
    spec = spectrum(a.mid, fs, f0, onset + 0.06, onset + 0.30)
    return {"peak_db": a.peak_db(), "lufs06": a.lufs(onset, onset + 0.6), "attack_ms": (i90 - i10) / fs * 1000.0,
            "dur20": float(below[0] / fs) if len(below) else float("nan"), "h2": spec["harm"][1], "h3": spec["harm"][2], "ntr": spec["ntr"],
            "centroid": spec["centroid"]}


def check_baseline(rep, ctx):
    picks = [("C5", 72, "do"), ("A5", 81, "la"), ("E6", 88, "highMi")]
    ids = [f"{eng}_note_{nid}" for eng in ("legacy", "fable5") for _, _, nid in picks]
    if not ctx.has(*ids, *[f"new_note_{nid}" for _, _, nid in picks]):
        rep.section("J 기준선 비교 (건너뜀)")
        return
    rep.section("J 기준선 비교: 예전 소리 / Fable5 프로토타입 / 새 소리 (표는 참고용)")
    table = {}
    print("    음   소리      피크dBFS 라우드니스(0.6s) 어택ms  -20dB까지  H2dB   H3dB   NTR dB  중심Hz")
    for key, midi, nid in picks:
        for eng, label in (("legacy", "예전"), ("fable5", "Fable5"), ("new", "새 소리")):
            job = ctx.jobs[f"{eng}_note_{nid}" if eng != "new" else f"new_note_{nid}"]
            a = ctx.audio(job["id"])
            on = job["events"][0]["t"]
            m = decay_metrics(a, midi, on)
            table.setdefault(key, {})[eng] = m
            print(f"    {key:<4} {label:<7} {m['peak_db']:8.1f} {m['lufs06']:12.1f} {m['attack_ms']:9.1f} {m['dur20']:8.2f} {m['h2']:7.1f} {m['h3']:6.1f} {m['ntr']:7.1f} {m['centroid']:7.0f}")
    rep.metrics["baseline"] = table
    over = max(t["new"]["peak_db"] - t["legacy"]["peak_db"] for t in table.values())
    rep.check("J1 최대 음량이 예전 소리를 넘지 않는다", over <= 1.0,
              f"새 소리 피크가 예전 소리보다 최대 {over:+.1f} dB (기준 ≤ +1). 새 소리는 길게 유지되므로 체감 음량은 더 큽니다: 첫 0.6초 라우드니스 "
              + ", ".join(f"{t['new']['lufs06'] - t['legacy']['lufs06']:+.1f}" for t in table.values()) + " LU")


# ---------------------------------------------------------------------------------------------
# 음량 보정
# ---------------------------------------------------------------------------------------------
def calibrate(ctx, target):
    jobs = note_jobs(ctx)
    if len(jobs) < 20:
        sys.exit("notes 그룹 20음이 필요합니다: node render_audio.mjs --only notes")
    old = list(ctx.manifest.get("trimDb") or [0.0] * 20)
    measured = []
    for job in jobs:
        a = ctx.audio(job["id"])
        measured.append(a.lufs(a.onset + 0.6, a.onset + 1.3))
    new = [o + (target - m) for o, m in zip(old, measured)]
    mean = float(np.mean(new))
    src = (ROOT / "src" / "ocarinaSynth.js").read_text(encoding="utf-8")
    base = re.search(r"const BASE_LEVEL = ([0-9.]+);", src)
    print(f"현재 라우드니스 {min(measured):.2f} ~ {max(measured):.2f} LUFS (편차 {max(measured) - min(measured):.2f} LU), 목표 {target:.1f} LUFS")
    print(f"보정표 평균 {mean:+.2f} dB" + (f" → BASE_LEVEL {float(base.group(1)):.4f} 를 {float(base.group(1)) * 10 ** (mean / 20):.4f} 로 바꾸고 평균을 뺀 표를 쓰는 편이 깔끔합니다." if base else ""))
    print("\nexport const LOUDNESS_TRIM_DB = [")
    for i in range(0, 20, 10):
        print("  " + ", ".join(f"{v - mean:.2f}" for v in new[i: i + 10]) + ",")
    print("];")
    print("\n(평균을 뺀 표입니다. BASE_LEVEL을 위 값으로 함께 바꾼 뒤 다시 렌더·검증하세요.)")


# ---------------------------------------------------------------------------------------------
# 검출기 자체 검증
# ---------------------------------------------------------------------------------------------
def tone_clicks(a):
    return find_clicks(a.mid, a.fs, (), hp=TONE_HP, floor=TONE_ABS)


def check_detector(rep, ctx):
    """클릭 검출기가 정말 클릭을 잡는지 확인한다: 깨끗한 톤 렌더에 인위적인 불연속을 넣어 본다."""
    job = ctx.jobs.get("tone_note_C5")
    if not job:
        return
    rep.section("검출기 자체 검증 (톤만 렌더에 인위적 불연속 삽입)")
    a = ctx.audio(job["id"])
    clean, floor_peak = tone_clicks(a)
    n0 = int(0.9 * a.fs)
    rows = []
    for step in (3e-3, 1e-3, 3e-4):
        x = a.mid.copy()
        x[n0:] += step
        rows.append((step, len(find_clicks(x, a.fs, (), hp=TONE_HP, floor=TONE_ABS)[0])))
    y = a.mid.copy()
    y[n0] = 0.0  # 한 샘플 드롭아웃
    drop = len(find_clicks(y, a.fs, (), hp=TONE_HP, floor=TONE_ABS)[0])
    z = a.mid.copy()
    z[n0:] *= 0.97  # 3% 게인 계단 (포락선이 갑자기 3% 줄어듦)
    gain_step = len(find_clicks(z, a.fs, (), hp=TONE_HP, floor=TONE_ABS)[0])
    rep.check("V1 클릭 검출기가 작동한다", len(clean) == 0 and rows[0][1] > 0 and rows[1][1] > 0 and drop > 0 and gain_step > 0,
              f"원본 오검출 {len(clean)}건(고역 바닥 {db(floor_peak):.0f} dBFS), 불연속 " + ", ".join(f"{db(s_):.0f} dBFS→{c}건" for s_, c in rows)
              + f", 한 샘플 드롭아웃 {drop}건, 3% 게인 계단 {gain_step}건")


def check_tone_clicks(rep, ctx):
    jobs = ctx.group("tone")
    if not jobs:
        rep.section("B7 톤 경로 클릭 (건너뜀)")
        return
    rep.section("B7 톤 경로 클릭: 숨소리를 끈 렌더, 시작·전환·끊김 모두 포함 (제외 구간 없음)")
    total, rows = 0, []
    for job in jobs:
        a = ctx.audio(job["id"])
        found, peak = tone_clicks(a)
        total += len(found)
        rows.append((job["id"], len(found), peak, found))
    for jid, n, peak, found in rows:
        extra = "" if not n else "  ← " + ", ".join(f"{t:.3f}s({db(h):.0f} dBFS)" for t, h in found[:4])
        rep.note(f"{jid:<28} 고역(>10 kHz) 최대 {db(peak):6.1f} dBFS, 클릭 {n}건{extra}")
    rep.metrics["tone_clicks"] = total
    rep.check("B7 톤 경로 클릭", total == 0, f"{len(rows)}개 렌더에서 {total}건 (기준: 10 kHz 이상 스파이크 < -74 dBFS)")


# ---------------------------------------------------------------------------------------------
def main():
    parser = argparse.ArgumentParser(description="렌더된 오카리나 합성음 검증")
    parser.add_argument("--dir", default="out/audio")
    parser.add_argument("--calibrate", action="store_true")
    parser.add_argument("--target", type=float, default=TARGET_LUFS)
    parser.add_argument("--figure", default=None)
    args = parser.parse_args()

    directory = (ROOT / args.dir).resolve()
    if not (directory / "manifest.json").exists():
        sys.exit(f"{directory}/manifest.json 이 없습니다. 먼저 node render_audio.mjs 를 실행하세요.")
    ctx = Context(directory)
    if args.calibrate:
        calibrate(ctx, args.target)
        return

    print(f"오카리나 합성음 검증 — 엔진 v{ctx.manifest.get('engineVersion')}, 렌더 {ctx.manifest.get('rendered')}")
    rep = Report()
    check_detector(rep, ctx)
    check_tone_clicks(rep, ctx)
    check_notes(rep, ctx, args.target)
    check_hold(rep, ctx)
    check_legato(rep, ctx)
    check_repeat(rep, ctx)
    check_samplerate(rep, ctx)
    check_variants(rep, ctx)
    check_melody(rep, ctx)
    check_baseline(rep, ctx)

    (directory / "report.json").write_text(json.dumps(rep.metrics, ensure_ascii=False, indent=1, default=float), encoding="utf-8")
    failed = [r for r in rep.rows if not r[1]]
    print(f"\n통과 {len(rep.rows) - len(failed)} / 실패 {len(failed)}  (측정값: {directory / 'report.json'})")
    if args.figure:
        try:
            from verify_audio_figure import draw  # noqa: PLC0415 (선택 기능: matplotlib 필요)
        except ImportError as error:
            print(f"개요 그림을 건너뜁니다 ({error}). pip install matplotlib 후 다시 실행하세요.")
        else:
            draw(ctx, rep, Path(args.figure))
    for name, _, detail in failed:
        print(f"  ✘ {name}: {detail}")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
