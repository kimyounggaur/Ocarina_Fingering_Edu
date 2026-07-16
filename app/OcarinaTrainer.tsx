"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import notesJson from "@/src/notes.json";
import {
  COLORS,
  applyNote,
  changedFingerIds,
  interpolateScene,
  miniStripData,
  renderBackSVG,
  renderFrontSVG,
} from "@/src/hand.js";

type Note = (typeof notesJson)[number];
type SkinTone = "basic" | "deep" | "light";
type Scene = ReturnType<typeof applyNote>;
type RenderOptions = { ghost?: boolean; skin?: SkinTone; prefix?: string };
type RenderSvg = (note: Note, opts: RenderOptions, scene?: Scene) => string;

const NOTES = notesJson as Note[];
const NATURAL_MIDIS = new Set([69, 71, 72, 74, 76, 77, 79, 81, 83, 84, 86, 88]);
const KEY_MAP = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0", "Q", "W", "E", "R", "T", "Y", "U", "I", "O", "P"];
const renderFront = renderFrontSVG as unknown as RenderSvg;
const renderBack = renderBackSVG as unknown as RenderSvg;

function buildSvgPair(note: Note, scene: Scene, ghost: boolean, skin: SkinTone) {
  return {
    front: renderFront(note, { ghost, skin, prefix: `app-${note.id}-front` }, scene),
    back: renderBack(note, { ghost, skin, prefix: `app-${note.id}-back` }, scene),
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
}: {
  checked: boolean;
  label: string;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="toggle-control">
      <input checked={checked} onChange={(event) => onChange(event.target.checked)} type="checkbox" />
      <span className="toggle-track" aria-hidden="true"><i /></span>
      <span>{label}</span>
    </label>
  );
}

function StateStrip({ note }: { note: Note }) {
  const entries = miniStripData(note);
  return (
    <div className="state-strip" aria-label={`${note.name} 12개 구멍 상태`}>
      {entries.map((entry, index) => (
        <div className={`state-dot ${index === 2 || index === 7 ? "group-start" : ""}`} key={entry.id}>
          <span>{entry.id}</span>
          <i
            aria-label={`${entry.id} ${entry.status === "closed" ? "막음" : entry.status === "half" ? "반만 막음" : "열림"}`}
            className={`status-${entry.status}`}
            style={{ "--hand-color": entry.color } as React.CSSProperties}
          >
            {entry.symbol}
          </i>
        </div>
      ))}
    </div>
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
  const [selectedIndex, setSelectedIndex] = useState(3);
  const [ghost, setGhost] = useState(false);
  const [skin, setSkin] = useState<SkinTone>("basic");
  const [slow, setSlow] = useState(false);
  const [sound, setSound] = useState(true);
  const [chromatic, setChromatic] = useState(true);
  const [pulse, setPulse] = useState(0);
  const initialNote = NOTES[3];
  const initialScene = useMemo(() => applyNote(initialNote), [initialNote]);
  const [svgPair, setSvgPair] = useState(() => buildSvgPair(initialNote, initialScene, false, "basic"));
  const sceneRef = useRef<Scene>(initialScene);
  const frameRef = useRef<number | null>(null);
  const audioRef = useRef<AudioContext | null>(null);
  const currentNote = NOTES[selectedIndex];

  const visibleNotes = useMemo(
    () => chromatic ? NOTES : NOTES.filter((note) => NATURAL_MIDIS.has(note.midi)),
    [chromatic],
  );

  const playTone = useCallback((midi: number) => {
    if (!sound || typeof window === "undefined") return;
    const AudioContextClass = window.AudioContext || (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextClass) return;
    const context = audioRef.current || new AudioContextClass();
    audioRef.current = context;
    const now = context.currentTime;
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    const overtone = context.createOscillator();
    const overtoneGain = context.createGain();
    const frequency = 440 * 2 ** ((midi - 69) / 12);
    oscillator.type = "sine";
    oscillator.frequency.value = frequency;
    overtone.type = "sine";
    overtone.frequency.value = frequency * 2;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.15, now + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.75);
    overtoneGain.gain.setValueAtTime(0.0001, now);
    overtoneGain.gain.exponentialRampToValueAtTime(0.025, now + 0.025);
    overtoneGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.48);
    oscillator.connect(gain).connect(context.destination);
    overtone.connect(overtoneGain).connect(context.destination);
    oscillator.start(now);
    overtone.start(now);
    oscillator.stop(now + 0.8);
    overtone.stop(now + 0.55);
  }, [sound]);

  const chooseNote = useCallback((index: number, withSound = true) => {
    const normalized = (index + NOTES.length) % NOTES.length;
    setSelectedIndex(normalized);
    setPulse((value) => value + 1);
    if (withSound) playTone(NOTES[normalized].midi);
  }, [playTone]);

  useEffect(() => {
    const targetScene = applyNote(currentNote);
    const fromScene = sceneRef.current;
    if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const changed = changedFingerIds(fromScene, targetScene);
    if (reduced || changed.length === 0) {
      sceneRef.current = targetScene;
      setSvgPair(buildSvgPair(currentNote, targetScene, ghost, skin));
      return;
    }

    const startedAt = performance.now();
    let maxRenderMs = 0;
    const tick = (now: number) => {
      const result = interpolateScene(fromScene, targetScene, now - startedAt, slow);
      const renderStarted = performance.now();
      const nextPair = buildSvgPair(currentNote, result.scene, ghost, skin);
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
  }, [currentNote, ghost, skin, slow]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.repeat || event.altKey || event.ctrlKey || event.metaKey) return;
      const target = event.target as HTMLElement | null;
      if (target?.matches("input, select, textarea, button")) return;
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

  useEffect(() => () => {
    if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    void audioRef.current?.close();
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
            <Toggle checked={sound} label="음정 소리" onChange={setSound} />
          </div>
          <label className="skin-select">
            <span>피부톤</span>
            <select value={skin} onChange={(event) => setSkin(event.target.value as SkinTone)}>
              <option value="basic">기본</option>
              <option value="deep">딥</option>
              <option value="light">라이트</option>
            </select>
          </label>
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
              <div className="svg-stage" dangerouslySetInnerHTML={{ __html: svgPair.front }} />
            </div>
            <div className="back-view">
              <span className="view-label">뒷면 · 양손 엄지</span>
              <div className="svg-stage" dangerouslySetInnerHTML={{ __html: svgPair.back }} />
              <small>노래구멍은 막지 않아요</small>
            </div>
          </div>

          <div className="tip-row">
            <span aria-hidden="true">TIP</span>
            <p>{currentNote.tip}</p>
          </div>
          <StateStrip note={currentNote} />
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
          <li><span>01</span><p><b>손끝 색을 봐요</b>핑크는 왼손, 차콜은 오른손이에요.</p></li>
          <li><span>02</span><p><b>움직임을 따라 해요</b>들린 손가락과 눌린 손가락을 비교해요.</p></li>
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
