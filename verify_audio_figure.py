# -*- coding: utf-8 -*-
"""verify_audio.py --figure PATH 가 부르는 개요 그림. 렌더된 WAV와 검증 측정값만 쓴다 (엔진 코드는 보지 않는다).

색·마크는 dataviz 규칙을 따른다: 같은 대상은 늘 같은 색(새 소리 = 파랑, Fable5 = 주황, 예전 소리 = 청록),
선 2 px, 머리카락 굵기의 실선 격자, 범례는 헤더에 한 번, 글자는 잉크 토큰(계열 색을 쓰지 않음), 히트맵은 파랑 한 색 계열.
그림 속 숫자(배음, 어택, 음량 편차)는 verify_audio.py 표와 같은 계산에서 나온 값이다.
"""
from pathlib import Path

import numpy as np
from scipy import signal

SURFACE = "#fcfcfb"
INK, INK2, MUTED = "#0b0b0b", "#52514e", "#898781"
GRID, AXIS = "#e1e0d9", "#c3c2b7"
C_NEW, C_FABLE, C_OLD = "#2a78d6", "#eb6834", "#1baf7a"
BLUE_RAMP = ["#cde2fb", "#b7d3f6", "#9ec5f4", "#86b6ef", "#6da7ec", "#5598e7", "#3987e5",
             "#2a78d6", "#256abf", "#1c5cab", "#184f95", "#104281", "#0d366b"]
LINE = 1.5  # pt (= 2 CSS px)

W, H = 11.0, 14.5          # inches
ML, MR, GAP = 0.85, 0.45, 1.0
COLW = (W - ML - MR - GAP) / 2
HEAD = 2.05
ROW = 2.7
ROLL = 1.25


def draw(ctx, rep, path):
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    from matplotlib import font_manager
    from matplotlib.colors import LinearSegmentedColormap
    from matplotlib.lines import Line2D
    from matplotlib.patches import FancyBboxPatch
    from matplotlib.ticker import NullLocator

    import verify_audio as va

    need = ["new_note_do", "fable5_note_do", "legacy_note_do", "new_hold_C5", "new_melody_legato", "new_melody_tongued"]
    if not ctx.has(*need) or len(va.note_jobs(ctx)) < 20:
        raise SystemExit("그림에 필요한 렌더가 없습니다: node render_audio.mjs (전체) 후 다시 실행하세요.")

    names = {f.name for f in font_manager.fontManager.ttflist}
    font = next((n for n in ("Noto Sans CJK KR", "Noto Sans KR", "NanumGothic", "Malgun Gothic", "AppleGothic") if n in names), "DejaVu Sans")
    plt.rcParams.update({"font.family": font, "axes.unicode_minus": False, "text.color": INK, "figure.facecolor": SURFACE})

    metrics = rep.metrics
    notes = metrics["notes"]
    engines = [("new", "새 소리", C_NEW, "new_note_do"), ("fable5", "Fable5 프로토타입", C_FABLE, "fable5_note_do"),
               ("legacy", "예전 소리 (사인파 + 옥타브)", C_OLD, "legacy_note_do")]
    layer = {"new": 4, "fable5": 3, "legacy": 2}  # 새 소리가 맨 위에 그려지게
    f0 = va.midi_freq(72)

    # -----------------------------------------------------------------------------------------
    # 데이터
    # -----------------------------------------------------------------------------------------
    def band_spectrum(a, t0, t1, width=0.03):
        """배음 표(J)와 같은 계산: 창 안에서 중심 주파수 ±3 % 대역의 에너지를 H1 대역 에너지로 나눈 dB (정Q 스펙트럼)."""
        s = va.seg(a.mid, a.fs, t0, t1)
        nfft = 1 << int(np.ceil(np.log2(len(s) * 4)))
        power = np.abs(np.fft.rfft(s * np.hanning(len(s)), nfft)) ** 2
        freqs = np.fft.rfftfreq(nfft, 1 / a.fs)
        csum = np.concatenate([[0.0], np.cumsum(power)])

        def band(fc):
            lo = np.searchsorted(freqs, np.asarray(fc) * (1 - width), side="left")
            hi = np.searchsorted(freqs, np.asarray(fc) * (1 + width), side="right")
            return csum[hi] - csum[lo]

        centers = np.geomspace(250.0, 8000.0, 800)
        return centers, 10.0 * np.log10(np.maximum(band(centers) / band(f0), 1e-14))

    def level_db(a):
        p = va.smooth(a.mid ** 2, a.fs, 20.0)
        return np.arange(len(p)) / a.fs - a.onset, 10.0 * np.log10(np.maximum(p, 1e-17))

    # -----------------------------------------------------------------------------------------
    # 바탕
    # -----------------------------------------------------------------------------------------
    fig = plt.figure(figsize=(W, H), dpi=200, facecolor=SURFACE)

    def axes_at(x, top, w, h):
        return fig.add_axes([x / W, 1 - (top + h) / H, w / W, h / H])

    def style(ax, grid_axis="y"):
        ax.set_facecolor(SURFACE)
        for side in ("top", "right"):
            ax.spines[side].set_visible(False)
        for side in ("left", "bottom"):
            ax.spines[side].set_color(AXIS)
            ax.spines[side].set_linewidth(0.75)
        ax.tick_params(axis="both", colors=AXIS, labelcolor=INK2, length=3, width=0.75, labelsize=8)
        if grid_axis:
            ax.grid(axis=grid_axis, color=GRID, linewidth=0.75, linestyle="-")
        ax.set_axisbelow(True)

    def titled(ax, title, subtitle):
        ax.set_title(title, loc="left", fontsize=11, fontweight="bold", color=INK, pad=21)
        ax.text(0, 1.025, subtitle, transform=ax.transAxes, fontsize=8, color=INK2, va="bottom", ha="left")

    def label(ax, text, xy, xytext, **kw):
        ax.annotate(text, xy=xy, xytext=xytext, fontsize=7.6, color=INK2, va="center",
                    arrowprops=dict(arrowstyle="-", color=AXIS, linewidth=0.75, shrinkA=0, shrinkB=2), **kw)

    # -----------------------------------------------------------------------------------------
    # 헤더: 제목, 범례(① ② ④ 공통), 숫자 타일
    # -----------------------------------------------------------------------------------------
    hdr = fig.add_axes([0, 1 - HEAD / H, 1, HEAD / H])
    hdr.set_xlim(0, W)
    hdr.set_ylim(0, HEAD)
    hdr.axis("off")
    hdr.text(ML - 0.3, HEAD - 0.36, f"오카리나 합성음 v{ctx.manifest.get('engineVersion', '?')} · 검증 개요", fontsize=17, fontweight="bold", va="center")
    hdr.text(ML - 0.3, HEAD - 0.66,
             "실제 엔진을 Chromium(Web Audio)에서 오프라인 렌더한 WAV를 Python(numpy/scipy)으로 독립 측정했습니다. 기준값은 설계 목표이며, 최종 판단은 귀로 합니다.",
             fontsize=8.2, color=INK2, va="center")

    x = ML - 0.3
    for _, text, color, _ in engines:  # 범례: 색 선 + 이름 (이름은 잉크색)
        hdr.plot([x, x + 0.32], [HEAD - 0.97] * 2, color=color, linewidth=LINE, solid_capstyle="round")
        t = hdr.text(x + 0.42, HEAD - 0.97, text, fontsize=8.6, va="center", color=INK)
        fig.canvas.draw()
        x += 0.42 + t.get_window_extent(fig.canvas.get_renderer()).width / fig.dpi + 0.4
    hdr.text(x, HEAD - 0.97, "(① ② ④ 공통)", fontsize=8, va="center", color=MUTED)

    passed = sum(1 for _, ok, _ in rep.rows if ok)
    worst_pitch = max(abs(m["pitch_err"]) for m in notes)
    lufs = [m["lufs"] for m in notes]
    clicks = (metrics.get("tone_clicks", 0) + sum(m["clicks"] for m in notes) + sum(v["clicks"] for v in metrics.get("hold", []))
              + sum(v["clicks"] for v in metrics.get("legato", {}).values()) + metrics.get("interrupt", {}).get("clicks", 0)
              + sum(v["clicks"] for v in metrics.get("melody", {}).values()))
    tiles = [("검증 통과", f"{passed} / {len(rep.rows)}", "모든 항목이 기준 안" if passed == len(rep.rows) else "기준을 넘지 못한 항목이 있음"),
             ("음정 오차 (20음 중 최대)", f"{worst_pitch:.2f} cents", "기준 ≤ 2.5 cents"),
             ("음량 편차 (20음, 지속 구간)", f"{max(lufs) - min(lufs):.2f} LU", f"K-가중, 평균 {np.mean(lufs):.1f} LUFS · 기준 ≤ 1 LU".replace("-", "−")),
             ("클릭(불연속) 검출", f"{clicks}건", "숨소리를 끈 톤 경로 포함, 전체 렌더 기준")]
    gap, margin = 0.18, ML - 0.3
    tw = (W - 2 * margin - 3 * gap) / 4
    for i, (text, value, sub) in enumerate(tiles):
        x0 = margin + i * (tw + gap)
        hdr.add_patch(FancyBboxPatch((x0, 0.10), tw, 0.74, boxstyle="round,pad=0,rounding_size=0.06", linewidth=0.75,
                                     edgecolor=GRID, facecolor=SURFACE))
        hdr.text(x0 + 0.16, 0.70, text, fontsize=8.2, color=INK2, va="center")
        hdr.text(x0 + 0.16, 0.46, value, fontsize=17, fontweight="bold", va="center")
        hdr.text(x0 + 0.16, 0.22, sub, fontsize=7, color=MUTED, va="center")

    # -----------------------------------------------------------------------------------------
    # ① 스펙트럼 (배음 표 J와 같은 창·같은 계산)
    # -----------------------------------------------------------------------------------------
    ax = axes_at(ML, HEAD + 0.75, COLW, ROW)
    style(ax)
    base = metrics.get("baseline", {}).get("C5", {})
    for key, text, color, jid in engines:
        a = ctx.audio(jid)
        fc, s = band_spectrum(a, a.onset + 0.06, a.onset + 0.30)
        ax.plot(fc, s, color=color, linewidth=LINE, solid_joinstyle="round", zorder=layer[key])
    ax.set_xscale("log")
    ax.set_xlim(250, 8000)
    ax.set_ylim(-100, 6)
    ax.set_yticks(range(-100, 1, 20))
    ax.set_xticks([250, 500, 1000, 2000, 4000, 8000])
    ax.set_xticklabels(["250", "500", "1k", "2k", "4k", "8k"])
    ax.xaxis.set_minor_locator(NullLocator())
    ax.set_ylabel("H1(기본음) 대비 dB", fontsize=8, color=INK2)
    ax.set_xlabel("주파수 (Hz, 로그 눈금)", fontsize=8, color=INK2)
    titled(ax, "① 스펙트럼 · C5", "거의 순음에 가깝고 배음은 약합니다. 높은 쪽 바닥은 숨소리입니다")
    rows = [("새 소리", C_NEW, "new"), ("Fable5", C_FABLE, "fable5"), ("예전 소리", C_OLD, "legacy")]
    for i, (text, color, key) in enumerate(rows):
        y = 0.935 - i * 0.075
        ax.add_line(Line2D([0.50, 0.545], [y, y], transform=ax.transAxes, color=color, linewidth=LINE, solid_capstyle="round"))
        if key in base:
            h2, h3 = base[key]["h2"], base[key]["h3"]
            note = f"H2 {h2:.0f} · H3 ".replace("-", "−") + (f"{h3:.0f} dB".replace("-", "−") if h3 > -100 else "없음")
        else:
            note = ""
        ax.text(0.565, y, f"{text}  {note}", transform=ax.transAxes, fontsize=7.6, color=INK2, va="center")

    # -----------------------------------------------------------------------------------------
    # ② 시간 구조
    # -----------------------------------------------------------------------------------------
    ax = axes_at(ML + COLW + GAP, HEAD + 0.75, COLW, ROW)
    style(ax)
    plateaus = {}
    for key, text, color, jid in engines:
        t, y = level_db(ctx.audio(jid))
        keep = (t >= -0.05) & (t <= 2.0)
        ax.plot(t[keep], y[keep], color=color, linewidth=LINE, solid_joinstyle="round", zorder=layer[key])
        plateau = float(np.median(y[(t >= 0.15) & (t <= 0.6)]))
        after = np.flatnonzero((t > 0.6) & (y < plateau - 3.0))
        plateaus[key] = (plateau, float(t[after[0]]) if len(after) else float("nan"))
    ax.set_xlim(-0.05, 2.0)
    ax.set_ylim(-70, -10)
    ax.set_yticks(range(-70, -9, 10))
    ax.set_ylabel("출력 크기 (RMS, dBFS)", fontsize=8, color=INK2)
    ax.set_xlabel("누른 뒤 시간 (초)", fontsize=8, color=INK2)
    titled(ax, "② 시간 구조 · C5 한 음", "불고 있는 동안 크기가 유지됩니다 (예전 소리는 건반처럼 바로 사라짐)")
    p, e = plateaus["new"]
    ax.text(e + 0.07, p, f"새 소리 {e:.1f}초 유지", fontsize=7.6, color=INK2, va="center", ha="left")
    p, e = plateaus["fable5"]
    ax.text(e + 0.07, p + 1.0, f"Fable5 {e:.1f}초 유지", fontsize=7.6, color=INK2, va="center", ha="left")
    if "legacy" in base:
        ax.text(0.40, -47, f"예전 소리\n−20 dB까지 {base['legacy']['dur20']:.2f}초", fontsize=7.6, color=INK2, va="center", ha="left", linespacing=1.35)

    # -----------------------------------------------------------------------------------------
    # ③ 음정 궤적 (14 Hz 이하만 표시: 힐베르트 순간주파수의 측정 잡음을 걷어낸다)
    # -----------------------------------------------------------------------------------------
    ax = axes_at(ML, HEAD + 0.75 + ROW + 1.1, COLW, ROW)
    style(ax)
    job = ctx.jobs["new_hold_C5"]
    a = ctx.audio(job["id"])
    on, rel = job["events"][0]["t"], job["events"][0]["releaseAt"]
    env, inst = va.band_track(a.mid, a.fs, f0 * 0.8, f0 * 1.25)
    cent = va.cents(inst, f0)
    t = np.arange(len(cent)) / a.fs - on
    ref = float(np.median(va.seg(env, a.fs, on + 0.5, on + 1.5)))
    ok = np.flatnonzero((env >= 0.05 * ref) & (t >= 0.012) & (t <= rel - on - 0.02))
    ok = np.arange(ok[0], ok[-1] + 1)
    lp = signal.sosfiltfilt(signal.butter(4, 14.0, btype="lowpass", fs=a.fs, output="sos"), cent[ok])
    ax.axhline(0, color=AXIS, linewidth=0.75)
    ax.plot(t[ok], lp, color=C_NEW, linewidth=LINE, solid_joinstyle="round")
    ax.set_xlim(0, rel - on)
    ax.set_ylim(-20, 14)
    ax.set_yticks(range(-20, 15, 10))
    ax.set_ylabel("음정 (cents, C5 = 0)", fontsize=8, color=INK2)
    ax.set_xlabel("누른 뒤 시간 (초)", fontsize=8, color=INK2)
    titled(ax, "③ 음정 궤적 · C5 지속음", "사람이 부는 소리의 결: 낮게 시작해 올라오고, 조금 늦게 비브라토가 시작됩니다")
    hold = next((v for v in metrics.get("hold", []) if v["name"] == "C5"), None)
    label(ax, "낮게 시작해서 올라옴", xy=(0.03, float(lp[0])), xytext=(0.30, -15.5))
    if hold:
        ax.text(0.83, 11.2, f"비브라토 {hold['rate']:.1f} Hz · 깊이 ±{hold['depth']:.1f} cents (약 0.3초 뒤부터)", fontsize=7.6, color=INK2, va="center", ha="left")

    # -----------------------------------------------------------------------------------------
    # ④ 음마다 라우드니스 (누른 뒤 0.6초, 세 소리 모두 같은 창)
    # -----------------------------------------------------------------------------------------
    ax = axes_at(ML + COLW + GAP, HEAD + 0.75 + ROW + 1.1, COLW, ROW)
    style(ax)
    ends = []
    for key, text, color, _ in engines:
        vals = []
        for i in range(20):
            jid = next(j["id"] for j in ctx.manifest["jobs"] if j["group"] in ("notes", "baseline") and j["id"].startswith(f"{key}_note_")
                       and j["events"][0]["midi"] == 69 + i)
            a = ctx.audio(jid)
            vals.append(a.lufs(a.onset, a.onset + 0.6))
        ax.plot(range(20), vals, color=color, linewidth=LINE, solid_joinstyle="round")
        ends.append(vals)
    ax.set_xlim(-0.4, 23.2)
    ax.set_ylim(-32, -8)
    ax.set_yticks(range(-30, -9, 5))
    ax.set_xticks([i for i, n in enumerate(va.NOTE_NAMES) if "#" not in n])
    ax.set_xticklabels([n for n in va.NOTE_NAMES if "#" not in n], fontsize=7)
    ax.set_ylabel("라우드니스 (LUFS, K-가중)", fontsize=8, color=INK2)
    titled(ax, "④ 음마다 크기 · 20음", "음을 바꿔도 크기가 같아야 음정에만 집중할 수 있습니다 (누른 뒤 0.6초)")
    for vals in ends:
        ax.annotate(f"편차 {max(vals) - min(vals):.1f} LU", xy=(19, vals[-1]), xytext=(6, 0), textcoords="offset points", fontsize=7.6,
                    color=INK2, va="center", ha="left")

    # -----------------------------------------------------------------------------------------
    # ⑤ ⑥ 선율: 실제로 렌더한 소리의 피아노롤 (같은 기준으로 정규화해 둘을 비교할 수 있게)
    # -----------------------------------------------------------------------------------------
    cmap = LinearSegmentedColormap.from_list("blue", [SURFACE] + BLUE_RAMP)
    rolls = {}
    for name in ("legato", "tongued"):
        job = ctx.jobs[f"new_melody_{name}"]
        a = ctx.audio(job["id"])
        freqs, times, sxx = signal.spectrogram(a.mid, a.fs, window="hann", nperseg=4096, noverlap=3584, nfft=8192, mode="magnitude")
        band = (freqs >= 470) & (freqs <= 850)
        rolls[name] = (times, freqs[band], 20.0 * np.log10(np.maximum(sxx[band], 1e-9)), job)
    peak = max(z.max() for _, _, z, _ in rolls.values())
    tops = {"legato": HEAD + 0.75 + 2 * ROW + 2.2 + 0.0, "tongued": HEAD + 0.75 + 2 * ROW + 2.2 + ROLL + 0.8}
    meshes = {}
    for name, title, sub in (("legato", "⑤ 선율 · 이어서 (legato)", "음이 바뀌는 곳은 끊김 없이 이어지고, 같은 음을 되풀이하는 곳(미-미, 솔-솔, 도-도)은 다시 발음합니다"),
                             ("tongued", "⑥ 선율 · 끊어서 (tongued)", "모든 음을 새로 발음하고 음 사이를 띄웁니다")):
        times, freqs, z, job = rolls[name]
        ax = axes_at(ML, tops[name], W - ML - MR, ROLL)
        style(ax, grid_axis=None)
        meshes[name] = ax.pcolormesh(times, freqs, z - peak, cmap=cmap, vmin=-50, vmax=0, shading="auto")
        pitches = [("C5 도", 72), ("D5 레", 74), ("E5 미", 76), ("F5 파", 77), ("G5 솔", 79)]
        ax.set_yticks([va.midi_freq(m) for _, m in pitches])
        ax.set_yticklabels([n for n, _ in pitches], fontsize=7.4)
        ax.set_ylim(470, 850)
        ax.set_xlim(0, job["seconds"] - 0.6)
        ax.tick_params(axis="y", length=0)
        for side in ("left", "bottom"):
            ax.spines[side].set_visible(False)
        if name == "legato":
            ax.tick_params(axis="x", length=0, labelbottom=False)
        else:
            ax.set_xlabel("시간 (초)", fontsize=8, color=INK2)
        titled(ax, title, sub)

    cx0, cy = W - MR - 1.9, tops["legato"] - 0.40
    cax = fig.add_axes([cx0 / W, 1 - (cy + 0.07) / H, 1.9 / W, 0.07 / H])
    cbar = fig.colorbar(meshes["legato"], cax=cax, orientation="horizontal", ticks=[-50, -25, 0])
    cbar.ax.set_xticklabels(["−50", "−25", "0 dB"], fontsize=7)
    cbar.ax.tick_params(colors=AXIS, labelcolor=INK2, length=2, width=0.5, pad=1.5)
    cbar.ax.xaxis.set_ticks_position("top")
    cbar.outline.set_edgecolor(GRID)
    cbar.outline.set_linewidth(0.5)
    fig.text((cx0 - 0.12) / W, 1 - (cy + 0.035) / H, "소리 크기 (최대 = 0 dB)", fontsize=7.4, color=INK2, va="center", ha="right")

    fig.text(ML / W - 0.3 / W, 0.28 / H, "WAV 48 kHz · 새 소리는 균형 음색, 숨 세기는 운지표(notes.json)의 breath 값 · ③은 14 Hz 이하만 표시 · 측정 도구: verify_audio.py",
             fontsize=7.2, color=MUTED, va="center")

    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    fig.savefig(path, dpi=200, facecolor=SURFACE)
    plt.close(fig)
    print(f"개요 그림 저장: {path}")
