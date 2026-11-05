"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import notesJson from "@/src/notes.json";
import {
  applyNote,
  changedFingerIds,
  changedHoleIds,
  describeHole,
  holeStatus,
  interpolateScene,
  miniStripData,
  poseOf,
  renderBackSVG,
  renderFrontSVG,
} from "@/src/hand.js";
import { DURATIONS, OcarinaSynth, VOICINGS } from "@/src/ocarinaSynth.js";

type Note = (typeof notesJson)[number];
type SkinTone = "basic" | "deep" | "light";
type Look = "line" | "color";
type Scene = ReturnType<typeof applyNote>;
type HoleStatus = "open" | "closed" | "half";
type RenderOptions = {
  ghost?: boolean;
  skin?: SkinTone;
  prefix?: string;
  look?: Look;
  mirror?: boolean;
  numbers?: boolean;
  labels?: boolean;
  changed?: string[];
  focus?: string | null;
};
type RenderSvg = (note: Note, opts: RenderOptions, scene?: Scene) => string;
type Voicing = keyof typeof VOICINGS;
type SoundLength = keyof typeof DURATIONS;
/** What the ocarina voice needs to know to play one note; a preview passes the value that just changed. */
type SoundOptions = { sound: boolean; voicing: Voicing; vibrato: boolean; length: SoundLength };

/** Everything that changes how the two SVG views are drawn (not which note is shown). */
type ViewOptions = {
  ghost: boolean;
  skin: SkinTone;
  look: Look;
  mirror: boolean;
  numbers: boolean;
  changed: string[];
  focus: string | null;
};

const NOTES = notesJson as Note[];
const NATURAL_MIDIS = new Set([69, 71, 72, 74, 76, 77, 79, 81, 83, 84, 86, 88]);
const KEY_MAP = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0", "Q", "W", "E", "R", "T", "Y", "U", "I", "O", "P"];
const renderFront = renderFrontSVG as unknown as RenderSvg;
const renderBack = renderBackSVG as unknown as RenderSvg;

// Server render and first client render must agree, so every default lives in one place.
const DEFAULT_VIEW: ViewOptions = {
  ghost: false,
  skin: "basic",
  look: "line",
  mirror: false,
  numbers: true,
  changed: [],
  focus: null,
};
const NO_HOLES: string[] = [];
const VOICING_IDS = Object.keys(VOICINGS) as Voicing[];
const LENGTH_IDS = Object.keys(DURATIONS) as SoundLength[];
const LENGTH_TEXT: Record<SoundLength, string> = { short: "짧게", normal: "보통", long: "길게" };

const STATUS_TEXT: Record<HoleStatus, string> = { open: "열림", closed: "막음", half: "반만 막음" };
const POSE_TEXT: Record<string, string> = {
  UP: "구멍에서 손가락을 떼요",
  DOWN: "구멍을 막아요",
  SLID: "손가락을 앞으로 밀어 본구멍과 보조구멍을 함께 덮어요",
  HALF: "구멍을 반만 막아요",
};

function buildSvgPair(note: Note, scene: Scene, view: ViewOptions) {
  // Finger numbers and hand names are one learning aid, so one switch controls both.
  const common = {
    ghost: view.ghost,
    skin: view.skin,
    look: view.look,
    mirror: view.mirror,
    numbers: view.numbers,
    labels: view.numbers,
    changed: view.changed,
    focus: view.focus,
  };
  return {
    front: renderFront(note, { ...common, prefix: `app-${note.id}-front` }, scene),
    back: renderBack(note, { ...common, prefix: `app-${note.id}-back` }, scene),
  };
}

function BreathGauge({ strength }: { strength: number }) {
  return (
    <div className="breath-gauge" aria-label={`입김 세기 ${strength}/5`}>
      <span>입김</span>
      <div className="breath-bars" aria-hidden="true">
        {Array.from({ length: 5 }, (_, index) => (
          <i className={index < strength ? "is-filled" : ""} key={index} />
        ))}
      </div>
    </div>
  );
}

function Toggle({
  checked,
  label,
  onChange,
  disabled = false,
}: {
  checked: boolean;
  label: string;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <label className={`toggle-control${disabled ? " is-disabled" : ""}`}>
      <input checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)} type="checkbox" />
      <span className="toggle-track" aria-hidden="true"><i /></span>
      <span>{label}</span>
    </label>
  );
}

function StateStrip({
  note,
  changed,
  focusId,
  onFocus,
}: {
  note: Note;
  changed: string[];
  focusId: string | null;
  onFocus: (holeId: string) => void;
}) {
  const entries = miniStripData(note);
  return (
    <div className="state-strip" role="group" aria-label={`${note.name} 12개 구멍 상태 · 누르면 그 손가락만 따라가요`}>
      {entries.map((entry, index) => {
        const info = describeHole(entry.id);
        const isChanged = changed.includes(entry.id);
        return (
          <button
            aria-label={`${info?.label ?? entry.id} ${STATUS_TEXT[entry.status as HoleStatus]}${isChanged ? ", 직전 음에서 바뀜" : ""}`}
            aria-pressed={focusId === entry.id}
            className={`state-dot ${index === 2 || index === 7 ? "group-start" : ""} ${isChanged ? "is-changed" : ""}`}
            key={entry.id}
            onClick={() => onFocus(entry.id)}
            type="button"
          >
            <span aria-hidden="true">{entry.id}</span>
            <i
              aria-hidden="true"
              className={`status-${entry.status}`}
              style={{ "--hand-color": entry.color } as React.CSSProperties}
            >
              {entry.symbol}
            </i>
          </button>
        );
      })}
    </div>
  );
}

function FocusCaption({
  note,
  prevNote,
  focusId,
  onClear,
}: {
  note: Note;
  prevNote: Note | null;
  focusId: string | null;
  onClear: () => void;
}) {
  const info = focusId ? describeHole(focusId) : null;
  if (!focusId || !info) {
    return (
      <p className="focus-caption is-empty">손가락이나 아래 12칸을 눌러, 한 손가락만 따라가 보세요.</p>
    );
  }
  const status = holeStatus(note, focusId) as HoleStatus;
  const before = prevNote ? (holeStatus(prevNote, focusId) as HoleStatus) : null;
  const pose = poseOf(note, info.fingerId) as string;
  const detail = info.auxiliary
    ? `보조구멍은 ${STATUS_TEXT[status]} · ${POSE_TEXT[pose] ?? ""}`
    : POSE_TEXT[pose] ?? STATUS_TEXT[status];
  return (
    <div className="focus-caption" aria-live="polite">
      <i className={`hand-chip ${info.hand === "왼손" ? "left" : "right"}`} aria-hidden="true" />
      <b>{info.label}</b>
      <span>{detail}</span>
      {prevNote && before && before !== status && (
        <em>직전 음({prevNote.name}) {STATUS_TEXT[before]} → {STATUS_TEXT[status]}</em>
      )}
      <button onClick={onClear} type="button">해제 <kbd>Esc</kbd></button>
    </div>
  );
}

function StageLegend({ look, showChanges }: { look: Look; showChanges: boolean }) {
  return (
    <ul className="stage-legend" aria-label="그림 읽는 법">
      <li>
        <span className="swatch swatch-tips" aria-hidden="true"><i className="left" /><i className="right" /></span>
        손끝 색 점 = 막음
      </li>
      <li>
        <span className={`swatch ${look === "line" ? "swatch-hole-dark" : "swatch-hole-light"}`} aria-hidden="true" />
        {look === "line" ? "검은 구멍" : "흰 구멍"} = 열림
      </li>
      {showChanges && (
        <li>
          <span className="swatch swatch-change" aria-hidden="true" />
          점선 원 = 직전 음에서 바뀐 구멍
        </li>
      )}
    </ul>
  );
}

function Legend() {
  return (
    <div className="legend" aria-label="운지 기호 범례">
      <span><i className="legend-dot left" />● 왼손</span>
      <span><i className="legend-dot right" />● 오른손</span>
      <span><i className="legend-dot open" />○ 열기</span>
      <span><i className="legend-dot half" />◐ 반홀</span>
    </div>
  );
}

export default function OcarinaTrainer() {
  // `prev` is the note shown before the current one; it drives the "changed hole" rings.
  const [nav, setNav] = useState<{ index: number; prev: number | null }>({ index: 3, prev: null });
  const [ghost, setGhost] = useState(DEFAULT_VIEW.ghost);
  const [skin, setSkin] = useState<SkinTone>(DEFAULT_VIEW.skin);
  const [look, setLook] = useState<Look>(DEFAULT_VIEW.look);
  const [mirror, setMirror] = useState(DEFAULT_VIEW.mirror);
  const [numbers, setNumbers] = useState(DEFAULT_VIEW.numbers);
  const [showChanges, setShowChanges] = useState(true);
  const [focusHole, setFocusHole] = useState<string | null>(DEFAULT_VIEW.focus);
  const [slow, setSlow] = useState(false);
  const [sound, setSound] = useState(true);
  const [voicing, setVoicing] = useState<Voicing>("balanced");
  const [vibrato, setVibrato] = useState(true);
  const [soundLength, setSoundLength] = useState<SoundLength>("normal");
  const [chromatic, setChromatic] = useState(true);
  const [pulse, setPulse] = useState(0);
  const initialNote = NOTES[3];
  const initialScene = useMemo(() => applyNote(initialNote), [initialNote]);
  const [svgPair, setSvgPair] = useState(() => buildSvgPair(initialNote, initialScene, DEFAULT_VIEW));
  const sceneRef = useRef<Scene>(initialScene);
  const frameRef = useRef<number | null>(null);
  // Created on the first note (a user gesture), so the AudioContext is allowed to start.
  const synthRef = useRef<OcarinaSynth | null>(null);
  const selectedIndex = nav.index;
  const currentNote = NOTES[selectedIndex];
  const prevNote = nav.prev === null ? null : NOTES[nav.prev];

  const visibleNotes = useMemo(
    () => chromatic ? NOTES : NOTES.filter((note) => NATURAL_MIDIS.has(note.midi)),
    [chromatic],
  );

  const changedHoles = useMemo(
    () => (showChanges && prevNote ? (changedHoleIds(prevNote, currentNote) as string[]) : NO_HOLES),
    [showChanges, prevNote, currentNote],
  );

  const view = useMemo<ViewOptions>(
    () => ({ ghost, skin, look, mirror, numbers, changed: changedHoles, focus: focusHole }),
    [ghost, skin, look, mirror, numbers, changedHoles, focusHole],
  );

  // One voice for the whole page: notes that follow each other within a moment slur (the way a breath
  // carries from one fingering to the next), a repeated note is tongued again. `next` lets a settings
  // change preview itself before React has re-rendered with the new value.
  const playTone = useCallback((note: Note, next: Partial<SoundOptions> = {}) => {
    const options: SoundOptions = { sound, voicing, vibrato, length: soundLength, ...next };
    if (!options.sound || typeof window === "undefined") return;
    const synth = (synthRef.current ??= new OcarinaSynth());
    synth.setOptions({ voicing: options.voicing, vibrato: options.vibrato ? 1 : 0, length: options.length });
    synth.play(note.midi, { breath: note.breath });
  }, [sound, voicing, vibrato, soundLength]);

  const chooseNote = useCallback((index: number, withSound = true) => {
    const normalized = (index + NOTES.length) % NOTES.length;
    setNav((state) => (state.index === normalized ? state : { index: normalized, prev: state.index }));
    setPulse((value) => value + 1);
    if (withSound) playTone(NOTES[normalized]);
  }, [playTone]);

  const changeSound = (checked: boolean) => {
    setSound(checked);
    playTone(currentNote, { sound: checked });
  };
  const changeVoicing = (value: Voicing) => {
    setVoicing(value);
    playTone(currentNote, { voicing: value });
  };
  const changeVibrato = (checked: boolean) => {
    setVibrato(checked);
    playTone(currentNote, { vibrato: checked });
  };
  const changeSoundLength = (value: SoundLength) => {
    setSoundLength(value);
    playTone(currentNote, { length: value });
  };

  const toggleFocus = useCallback((holeId: string) => {
    setFocusHole((current) => (current === holeId ? null : holeId));
  }, []);

  // The SVG strings are injected as HTML, so taps are caught once on the container.
  const onStageClick = useCallback((event: React.MouseEvent<HTMLDivElement>) => {
    const hit = (event.target as Element | null)?.closest?.("[data-finger], [data-hole], [data-badge]");
    if (!hit) return;
    const id = hit.getAttribute("data-finger") ?? hit.getAttribute("data-hole") ?? hit.getAttribute("data-badge");
    if (id && describeHole(id)) toggleFocus(id);
  }, [toggleFocus]);

  useEffect(() => {
    const targetScene = applyNote(currentNote);
    const fromScene = sceneRef.current;
    if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const changed = changedFingerIds(fromScene, targetScene);
    if (reduced || changed.length === 0) {
      sceneRef.current = targetScene;
      setSvgPair(buildSvgPair(currentNote, targetScene, view));
      return;
    }

    const startedAt = performance.now();
    let maxRenderMs = 0;
    const tick = (now: number) => {
      const result = interpolateScene(fromScene, targetScene, now - startedAt, slow);
      const renderStarted = performance.now();
      const nextPair = buildSvgPair(currentNote, result.scene, view);
      maxRenderMs = Math.max(maxRenderMs, performance.now() - renderStarted);
      sceneRef.current = result.scene;
      setSvgPair(nextPair);
      if (!result.done) {
        frameRef.current = requestAnimationFrame(tick);
      } else {
        frameRef.current = null;
        console.info(`[ocarina-motion] ${changed.join(",")} · max SVG script ${maxRenderMs.toFixed(2)}ms/frame`);
      }
    };
    frameRef.current = requestAnimationFrame(tick);
    return () => {
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    };
  }, [currentNote, view, slow]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.repeat || event.altKey || event.ctrlKey || event.metaKey) return;
      const target = event.target as HTMLElement | null;
      if (event.key === "Escape" && !target?.matches("select, textarea")) {
        setFocusHole(null);
        return;
      }
      // Buttons and checkboxes keep working with the arrow / shortcut keys, so a learner can
      // press a 12-cell button or a toggle and keep stepping through the notes.
      if (target?.matches("select, textarea, input:not([type='checkbox'])")) return;
      if (event.key === "ArrowRight") {
        event.preventDefault();
        chooseNote(selectedIndex + 1);
        return;
      }
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        chooseNote(selectedIndex - 1);
        return;
      }
      const shortcutIndex = KEY_MAP.findIndex((key) => key.toLowerCase() === event.key.toLowerCase());
      if (shortcutIndex >= 0) {
        event.preventDefault();
        chooseNote(shortcutIndex);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [chooseNote, selectedIndex]);

  // Turning the sound off cuts a note that is still ringing; so does leaving the tab.
  useEffect(() => {
    if (!sound) synthRef.current?.stopAll();
  }, [sound]);

  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden) synthRef.current?.stopAll();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  useEffect(() => () => {
    if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    void synthRef.current?.close();
  }, []);

  return (
    <main>
      <header className="topbar">
        <a className="brand" href="#practice" aria-label="오카리나 손끝 교실 처음으로">
          <span className="brand-mark" aria-hidden="true">♪</span>
          <span><b>손끝 교실</b><small>12공 알토 C</small></span>
        </a>
        <div className="top-actions">
          <span className="key-help"><kbd>←</kbd><kbd>→</kbd> 음 이동</span>
          <button className="print-button" onClick={() => window.print()} type="button">운지표 인쇄</button>
        </div>
      </header>

      <section className="hero" id="practice">
        <div className="hero-copy">
          <div className="eyebrow"><span /> 손 모양으로 바로 익히는 운지</div>
          <h1>구멍이 아니라,<br /><em>손의 움직임</em>으로 기억하세요.</h1>
          <p>손끝이 어디로 움직이는지 천천히 살펴보고 소리를 들어보세요. 낮은 라부터 높은 미까지 20음을 한 화면에서 연습할 수 있어요.</p>
          <Legend />
        </div>
        <div className="hero-note" aria-hidden="true">
          <span>오늘의 시작음</span>
          <strong>도</strong>
          <small>C5</small>
        </div>
      </section>

      <section className="workspace" aria-label="운지 연습기">
        <aside className="settings-card">
          <div>
            <span className="section-kicker">보기 설정</span>
            <h2>내 눈에 편하게</h2>
          </div>
          <div className="settings-list">
            <Toggle checked={chromatic} label="반음까지 보기" onChange={setChromatic} />
            <Toggle checked={ghost} label="고스트 운지" onChange={setGhost} />
            <Toggle checked={slow} label="느리게 움직임" onChange={setSlow} />
            <Toggle checked={sound} label="음정 소리" onChange={changeSound} />
            <Toggle checked={vibrato} disabled={!sound} label="비브라토" onChange={changeVibrato} />
            <span className="settings-subhead">손 그림</span>
            <Toggle checked={numbers} label="번호·이름 표시" onChange={setNumbers} />
            <Toggle checked={showChanges} label="바뀐 구멍 표시" onChange={setShowChanges} />
            <Toggle checked={mirror} label="좌우 반전" onChange={setMirror} />
          </div>
          <div className="select-group">
            <label className="skin-select">
              <span>그림 스타일</span>
              <select value={look} onChange={(event) => setLook(event.target.value as Look)}>
                <option value="line">선화 (새 스타일)</option>
                <option value="color">입체 (기존)</option>
              </select>
            </label>
            <label className="skin-select">
              <span>피부톤</span>
              <select value={skin} onChange={(event) => setSkin(event.target.value as SkinTone)}>
                <option value="basic">기본</option>
                <option value="deep">딥</option>
                <option value="light">라이트</option>
              </select>
            </label>
            <label className="skin-select">
              <span>오카리나 음색</span>
              <select disabled={!sound} value={voicing} onChange={(event) => changeVoicing(event.target.value as Voicing)}>
                {VOICING_IDS.map((id) => (
                  <option key={id} value={id}>{VOICINGS[id].label}</option>
                ))}
              </select>
            </label>
            <label className="skin-select">
              <span>소리 길이</span>
              <select disabled={!sound} value={soundLength} onChange={(event) => changeSoundLength(event.target.value as SoundLength)}>
                {LENGTH_IDS.map((id) => (
                  <option key={id} value={id}>{LENGTH_TEXT[id]}</option>
                ))}
              </select>
            </label>
          </div>
          <div className="settings-note">
            <i aria-hidden="true">●</i>
            <p><b>고스트 운지</b><br />손 아래의 구멍 상태까지 함께 보여줘요.</p>
          </div>
        </aside>

        <article className="practice-card">
          <div className="note-header">
            <button className="round-nav" onClick={() => chooseNote(selectedIndex - 1)} type="button" aria-label="이전 음">←</button>
            <div className="note-title">
              <div className="note-meta">
                <span className="pitch-chip">{currentNote.pitch}</span>
                <span>MIDI {currentNote.midi}</span>
                {currentNote.badge && <span className={`badge ${currentNote.badge === "고급" ? "advanced" : ""}`}>{currentNote.badge}</span>}
              </div>
              <h2>{currentNote.name}</h2>
            </div>
            <BreathGauge strength={currentNote.breath} />
            <button className="round-nav" onClick={() => chooseNote(selectedIndex + 1)} type="button" aria-label="다음 음">→</button>
          </div>

          <div className={`instrument-stage ${ghost ? "is-ghost" : ""}`} key={pulse}>
            <span className="motion-ring" aria-hidden="true" />
            <div className="front-view">
              <span className="view-label">앞면 · 여덟 손가락</span>
              <div className="svg-stage" onClick={onStageClick} dangerouslySetInnerHTML={{ __html: svgPair.front }} />
            </div>
            <div className="back-view">
              <span className="view-label">뒷면 · 양손 엄지</span>
              <div className="svg-stage" onClick={onStageClick} dangerouslySetInnerHTML={{ __html: svgPair.back }} />
              <small>노래구멍은 막지 않아요</small>
            </div>
          </div>

          <div className="stage-meta">
            <FocusCaption
              focusId={focusHole}
              note={currentNote}
              onClear={() => setFocusHole(null)}
              prevNote={prevNote}
            />
            <StageLegend look={look} showChanges={showChanges} />
          </div>

          <div className="tip-row">
            <span aria-hidden="true">TIP</span>
            <p>{currentNote.tip}</p>
          </div>
          <StateStrip changed={changedHoles} focusId={focusHole} note={currentNote} onFocus={toggleFocus} />
          <div className="live-status" aria-live="polite">현재 음: {currentNote.name}, {currentNote.pitch}</div>
        </article>
      </section>

      <section className="note-library" aria-labelledby="note-library-title">
        <div className="library-heading">
          <div>
            <span className="section-kicker">20음 전체 차트</span>
            <h2 id="note-library-title">연습할 음을 골라보세요</h2>
          </div>
          <p>키보드 <kbd>1</kbd>–<kbd>0</kbd>, <kbd>Q</kbd>–<kbd>P</kbd>로도 바로 이동할 수 있어요.</p>
        </div>
        <div className="note-grid">
          {visibleNotes.map((note) => {
            const index = NOTES.findIndex((item) => item.id === note.id);
            const active = index === selectedIndex;
            return (
              <button
                aria-current={active ? "true" : undefined}
                className={`note-button ${active ? "is-active" : ""}`}
                key={note.id}
                onClick={() => chooseNote(index)}
                type="button"
              >
                <span className="shortcut">{KEY_MAP[index]}</span>
                <strong>{note.name}</strong>
                <small>{note.pitch}</small>
                <span className="mini-pattern" aria-hidden="true">
                  {miniStripData(note).map((entry) => (
                    <i className={`status-${entry.status}`} key={entry.id} style={{ "--hand-color": entry.color } as React.CSSProperties} />
                  ))}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      <section className="reading-guide">
        <div>
          <span className="section-kicker">차트 읽는 법</span>
          <h2>손이 가려도<br />운지는 선명하게.</h2>
        </div>
        <ol>
          <li><span>01</span><p><b>손끝 색과 번호를 봐요</b>핑크는 왼손, 차콜은 오른손이에요. 동그라미 숫자는 손가락 번호예요.</p></li>
          <li><span>02</span><p><b>움직임을 따라 해요</b>들린 손가락과 눌린 손가락을 비교하고, 점선 원이 있는 구멍부터 바꿔 보세요.</p></li>
          <li><span>03</span><p><b>아래 12칸을 확인해요</b>● 막기, ○ 열기, ◐ 반홀을 한 번 더 검산해요.</p></li>
        </ol>
      </section>

      <footer>
        <div className="brand footer-brand"><span className="brand-mark" aria-hidden="true">♪</span><span><b>손끝 교실</b><small>오카리나 리얼 핸드 운지 차트</small></span></div>
        <p>12공 알토 C · 낮은 라(A4)–높은 미(E6) · 한국 교재 표준 표기</p>
      </footer>
    </main>
  );
}
