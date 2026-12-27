"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Check, Copy, MoreHorizontal, Pin, PinOff, Undo2 } from "lucide-react";
import { Btn, Icon, MonoAction, Overlay, type OverlayHandle } from "@/components/kit";
import { Toast } from "@/components/kit/Toast";
import { brandCss } from "@/lib/brand-scale";
import {
  PRESENTER_ACTIONS, PRESENTER_POLL_MS, PRESENTER_UNDO_MS, QUESTION_MOVED_ON,
  type PresenterAction, type PresenterChange, type PresenterUndo,
} from "@/lib/presenter-controls";
import type { JoinCode } from "@/lib/qr";
import { QUESTION_CONTROLS } from "@/lib/question-controls";
import type { ProjectorView, Question } from "@/lib/rooms";
import { THEME_COLORS } from "@/lib/theme";
import { projectorQuestions, projectorSlots, ProjectorScreen, type ProjectorRow } from "./ProjectorScreen";
import { createPresenterPointerGuard } from "./presenter-pointer";
import { PRESENTING_IDLE_MS, usePresentingActivity } from "./usePresentingActivity";
import { useQuestionListActivity } from "./useQuestionListActivity";
import { useWallSessionRefresh } from "./use-wall-session-refresh";

type Feed = { view: ProjectorView; undo?: PresenterUndo };
type Notice = { text: string; undo?: PresenterUndo };
type WriteRender = { view: ProjectorView; focus?: "undo" | { questionId: string; pin: boolean } };
type PollFocus = { view: ProjectorView; control: HTMLButtonElement; primary?: HTMLButtonElement | null };
const REQUEST_TIMEOUT = 10_000;
const BAR_HIDE_DELAY_MS = 500;
const ROW_FOCUS = ".projector__tools button:focus-visible";
const TOAST_FOCUS = ".toast :focus-visible";

export function PresenterScreen({ initial, code, nonce }: { initial: ProjectorView; code: JoinCode; nonce?: string }) {
  const [view, setView] = useState(initial);
  useWallSessionRefresh(view.room.nextAutoOpenAt);
  const [available, setAvailable] = useState(true);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [copied, setCopied] = useState(false);
  const [pointer] = useState(createPresenterPointerGuard);
  const rowToolsActive = usePresentingActivity({ pointerOnly: true });
  const shell = useRef<HTMLDivElement>(null);
  const { listActive, preserveFocusOnReorder } = useQuestionListActivity(shell, ".projector__list");
  const [busy, setBusy] = useState(false);
  const [held, setHeld] = useState<Pick<ProjectorRow, "id" | "minHeight">[] | null>(null);
  const displayed = useRef<Pick<ProjectorRow, "id" | "minHeight">[]>([]);
  const lastOrder = useRef<string | undefined>(undefined);
  const writeRender = useRef<WriteRender | null>(null);
  const pollFocus = useRef<PollFocus | null>(null);
  const poll = useRef<AbortController | null>(null);
  const writing = useRef(false);
  const retryAt = useRef(0);
  const path = `/rooms/${initial.room.code}`;
  const url = `${path}/present/state`;
  const themeColor = view.room.brand?.dark.tokens["--house"] ?? THEME_COLORS.dark;
  const acting = listActive || busy || Boolean(notice?.undo);
  const latest = new Map([...(view.heldQuestions ?? []), ...view.questions].map(q => [q.id, q]));
  const rows: ProjectorRow[] = held
    ? held.map(row => ({ ...row, question: latest.get(row.id) }))
    : projectorQuestions(view.questions, projectorSlots(false, view.surveys.length > 0))
      .map(question => ({ id: question.id, question }));

  const focusWall = useCallback(() => {
    shell.current?.querySelector<HTMLElement>(".projector__title")?.focus();
  }, []);

  const dismissNotice = useCallback(() => {
    if (shell.current?.querySelector(TOAST_FOCUS)) focusWall();
    setNotice(null);
  }, [focusWall]);

  const hideControls = useCallback((nextNotice: Notice | null = null) => {
    if (shell.current?.querySelector(`${ROW_FOCUS}, ${TOAST_FOCUS}, .presenting-bar :focus-visible`)) focusWall();
    setAvailable(false);
    setNotice(nextNotice);
  }, [focusWall]);

  useLayoutEffect(() => {
    if (acting && !held) {
      setHeld(displayed.current);
      return;
    }
    if (!acting && held) {
      preserveFocusOnReorder(focusWall);
      setHeld(null);
      return;
    }
    const order = rows.map(({ id, question }) => `${id}:${question?.status ?? ""}`).join(",");
    if (lastOrder.current !== undefined && lastOrder.current !== order) pointer.hold();
    lastOrder.current = order;
    const elements = new Map(Array.from(shell.current?.querySelectorAll<HTMLElement>("[data-wall-question]") ?? [])
      .map(node => [node.dataset.wallQuestion, node]));
    displayed.current = rows.map(({ id, minHeight }) => ({
      id, minHeight: elements.get(id)?.getBoundingClientRect().height ?? minHeight,
    }));
  });

  useLayoutEffect(() => {
    const focused = pollFocus.current;
    if (focused?.view === view) {
      pollFocus.current = null;
      // Reordering a keyed row can blur its button. If More actions was
      // removed on a surviving row, use that question's primary control.
      if (document.activeElement === document.body) {
        const target = focused.control.isConnected ? focused.control : focused.primary;
        if (target?.isConnected) target.focus();
        else focusWall();
      }
    }

    const write = writeRender.current;
    if (write?.view !== view) return;
    writeRender.current = null;
    if (write.focus) {
      const selector = write.focus === "undo" ? ".toast button"
        : `button[${write.focus.pin ? "data-presenter-pin" : "data-presenter-question"}="${CSS.escape(write.focus.questionId)}"]`;
      const control = shell.current?.querySelector<HTMLButtonElement>(selector);
      if (control) control.focus();
      else focusWall();
    }
  }, [view, focusWall]);

  useEffect(() => {
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", themeColor);
  }, [themeColor]);

  useEffect(() => {
    let width = window.innerWidth;
    const resize = () => {
      if (width === window.innerWidth) return;
      width = window.innerWidth;
      // Keep the held order while the wall reflows. Heights from the old
      // width would otherwise keep shorter rows open until the tools fade.
      displayed.current = displayed.current.map(({ id }) => ({ id }));
      setHeld(current => current?.map(({ id }) => ({ id })) ?? null);
    };
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(dismissNotice, PRESENTER_UNDO_MS);
    return () => clearTimeout(timer);
  }, [notice, dismissNotice]);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(timer);
  }, [copied]);

  useEffect(() => {
    async function refresh() {
      if (!navigator.onLine || document.visibilityState !== "visible" || writing.current || poll.current
        || Date.now() < retryAt.current) return;
      const request = new AbortController();
      poll.current = request;
      const timeout = setTimeout(() => request.abort("timeout"), REQUEST_TIMEOUT);
      try {
        const query = new URLSearchParams(displayed.current.map(row => ["held", row.id]));
        const response = await fetch(`${url}?${query}`, {
          cache: "no-store", redirect: "error", signal: request.signal, headers: { Accept: "application/json" },
        });
        if (response.status === 429) retryAt.current = Date.now() + Number(response.headers.get("Retry-After")) * 1000;
        const { view: next } = await readFeed(response);
        if (!request.signal.aborted && !writing.current) {
          const control = shell.current?.querySelector<HTMLButtonElement>(ROW_FOCUS);
          const primary = control?.closest(".projector__tools")?.querySelector<HTMLButtonElement>("[data-presenter-question]");
          if (control) pollFocus.current = { view: next, control, primary };
          setView(next);
          setAvailable(true);
        }
      } catch {
        if (!request.signal.aborted || request.signal.reason === "timeout") hideControls();
      } finally {
        clearTimeout(timeout);
        if (poll.current === request) poll.current = null;
      }
    }
    const timer = setInterval(() => void refresh(), PRESENTER_POLL_MS);
    document.addEventListener("visibilitychange", refresh);
    const disconnected = () => {
      poll.current?.abort();
      hideControls();
    };
    window.addEventListener("offline", disconnected);
    return () => {
      clearInterval(timer);
      poll.current?.abort();
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("offline", disconnected);
    };
  }, [url, hideControls]);

  async function change(input: PresenterChange | PresenterUndo, text?: string, from?: HTMLButtonElement) {
    if (!available || writing.current) return;
    writing.current = true;
    setBusy(true);
    poll.current?.abort();
    const undoing = "wasPinned" in input;
    // Leave keyboard focus on Undo while its request settles or the toast expires.
    if (!undoing || !from) setNotice(null);
    try {
      const response = await fetch(url, {
        method: "POST", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(REQUEST_TIMEOUT),
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...input, held: displayed.current.map(row => row.id) }),
      });
      if (!response.ok) {
        hideControls(response.status === 409 || response.status === 404 ? { text: QUESTION_MOVED_ON } : null);
        return;
      }
      const next = await readFeed(response);
      if (!navigator.onLine) return;
      writeRender.current = { view: next.view };
      if (from === document.activeElement) {
        writeRender.current.focus = !undoing && input.action === "sendBack" ? "undo" : {
          questionId: input.questionId, pin: input.action === "pin" || input.action === "unpin",
        };
      }
      setView(next.view);
      setAvailable(true);
      setNotice(next.undo && text ? { text: `${PRESENTER_ACTIONS[input.action].notice} “${text}”`, undo: next.undo } : null);
    } catch {
      hideControls();
    } finally {
      writing.current = false;
      setBusy(false);
    }
  }

  async function copyWallLink() {
    try {
      await navigator.clipboard.writeText(new URL(`/r/${initial.room.code}/projector`, code.url).href);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return <div ref={shell} className="presenter" data-active={rowToolsActive || undefined}
    onPointerMoveCapture={pointer.move}
    onClickCapture={event => {
      if (!pointer.allowsClick(event) && (event.target as Element).closest(".projector__tools button, .toast button")) {
        event.preventDefault();
        event.stopPropagation();
      }
    }}>
    {view.room.brand && <style nonce={nonce} data-room-brand="">{brandCss(view.room.brand)}</style>}
    <ProjectorScreen {...view} code={code} presenter={{
      rows,
      bar: <PresenterBar available={available}>
        <Btn variant="primary" size="sm" tap href={path} fullLoad>Back to the console</Btn>
        <Btn variant="ghost" size="sm" tap type="button" onClick={() => void copyWallLink()}>
          <Icon glyph={copied ? Check : Copy} size={15} />
          <span aria-live="polite">{copied ? "Public wall link copied" : "Copy the public wall link"}</span>
        </Btn>
      </PresenterBar>,
      controls: question => available && <PresenterRowControls question={question}
        onAction={(action, from) => void change({ action, questionId: question.id }, question.text, from)} />,
      toast: notice && <Toast action={notice.undo && available && <Btn variant="ghost" size="sm" tap type="button"
        onClick={event => notice.undo && void change(notice.undo, undefined, event.detail === 0 ? event.currentTarget : undefined)}>
        Undo
      </Btn>}>{notice.text}</Toast>,
    }} />
  </div>;
}

function PresenterBar({ available, children }: { available: boolean; children: ReactNode }) {
  const strip = useRef<HTMLDivElement>(null);
  const touchTap = useRef(false);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [visibility, setVisibility] = useState<"visible" | "touch" | "hidden">("visible");
  const hideAfter = useCallback((delay: number) => {
    clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => setVisibility("hidden"), delay);
  }, []);

  useEffect(() => {
    hideAfter(PRESENTING_IDLE_MS);
    // A touch reveal stays available for the next tap on either button.
    const dismissOnOutsideTouch = (event: PointerEvent) => {
      if (event.pointerType === "touch" && !strip.current?.contains(event.target as Node)) {
        setVisibility(current => current === "touch" ? "hidden" : current);
      }
    };
    window.addEventListener("pointerdown", dismissOnOutsideTouch, true);
    return () => {
      window.removeEventListener("pointerdown", dismissOnOutsideTouch, true);
      clearTimeout(hideTimer.current);
    };
  }, [hideAfter]);

  function reveal(mode: "visible" | "touch") {
    clearTimeout(hideTimer.current);
    setVisibility(mode);
  }

  return <div ref={strip} className="presenting-strip"
    onPointerEnter={event => { if (event.pointerType !== "touch") reveal("visible"); }}
    onPointerLeave={event => { if (event.pointerType !== "touch") hideAfter(BAR_HIDE_DELAY_MS); }}
    onPointerDown={event => { touchTap.current = event.pointerType === "touch"; }}
    onClick={event => {
      // Reveal after the browser has picked this tap's target. Revealing on
      // pointerup can send the synthesized click to a previously hidden link.
      if (!touchTap.current || event.detail === 0) return;
      touchTap.current = false;
      reveal("touch");
    }}>
    <div className="presenting-strip__ground" data-theme="dark" aria-hidden="true" />
    <div className="presenting-bar presenting-bar--member" role="toolbar" aria-label="Presenting"
      data-visible={available && visibility !== "hidden" || undefined} inert={!available}>{children}</div>
  </div>;
}

async function readFeed(response: Response): Promise<Feed> {
  if (!response.ok) throw new Error("Presenter wall request refused");
  const feed: Feed = await response.json();
  if (!feed.view?.room || !Array.isArray(feed.view.questions) || !Array.isArray(feed.view.surveys)) {
    throw new Error("Presenter wall response unavailable");
  }
  return feed;
}

function PresenterRowControls({ question, onAction }: {
  question: Question;
  onAction: (action: PresenterAction, from?: HTMLButtonElement) => void;
}) {
  const menu = useRef<OverlayHandle>(null);
  const more = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const [open, setOpen] = useState(false);
  const answered = question.status === "answered";
  const action = answered ? "markUnanswered" : "markAnswered";
  const pin = question.pinned ? "unpin" : "pin";
  return <>
    <MonoAction type="button" icon title={QUESTION_CONTROLS[action]} aria-label={QUESTION_CONTROLS[action]}
      data-presenter-question={question.id}
      onClick={event => onAction(action, event.detail === 0 ? event.currentTarget : undefined)}>
      <Icon glyph={answered ? Undo2 : Check} size={20} />
    </MonoAction>
    {!answered && <>
      <MonoAction type="button" icon title={QUESTION_CONTROLS[pin]} aria-label={QUESTION_CONTROLS[pin]}
        data-presenter-pin={question.id}
        onClick={event => onAction(pin, event.currentTarget)}>
        <Icon glyph={question.pinned ? PinOff : Pin} size={20} />
      </MonoAction>
      <MonoAction ref={more} type="button" icon aria-label="More actions" aria-expanded={open} aria-controls={menuId} popoverTarget={menuId}>
        <Icon glyph={MoreHorizontal} size={20} />
      </MonoAction>
      <Overlay ref={menu} presentation="popover" id={menuId} label="More actions" onOpenChange={setOpen}>
        <MonoAction type="button" btn onClick={event => {
          menu.current?.close();
          const from = event.detail === 0 ? more.current ?? undefined : undefined;
          from?.focus();
          onAction("sendBack", from);
        }}>
          <Icon glyph={Undo2} size={15} /> {QUESTION_CONTROLS.sendBack}
        </MonoAction>
      </Overlay>
    </>}
  </>;
}
