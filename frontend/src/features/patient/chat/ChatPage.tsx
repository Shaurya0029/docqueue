import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { Icon } from "../../../components/icons";
import { Button, Card, Spinner, cx } from "../../../components/ui";
import { apiErrorCode, apiErrorMessage } from "../../../lib/api";
import { msg, useT, type Vars } from "../../../lib/i18n";
import { cityOf, usePatientLocation } from "../../../lib/location";
import {
  FALLBACK_TEXT,
  FOLLOW_UP_TEXT,
  STARTERS,
  SYMPTOM_NOTE_KEY,
  roughLocation,
  sendTriage,
  useChatStatus,
  type EmergencyTrigger,
  type TriageResult,
  type VisitFor,
} from "./chatApi";
import { EmergencyCard } from "./EmergencyCard";
import { ChatBooking } from "./ChatBooking";

/** Only this flag is stored (on the device): that the patient has seen the notice. Never the chat. */
const NOTICE_KEY = "medora.chat.noticeSeen";

/** Bot lines are stored as English keys and translated when shown, so switching language re-renders them. */
type Line = { id: number; from: "you"; text: string } | { id: number; from: "bot"; key: string; vars?: Vars };

type Stage =
  | { kind: "chatting" }
  | { kind: "emergency"; trigger: EmergencyTrigger }
  | { kind: "booking"; specialty: string; visitFor: VisitFor | null; near?: { latitude: number; longitude: number } };

type Failure = { code?: string; message: string; retry: boolean };

const STARTER_ICONS = ["activity", "sparkles", "users", "navigation", "heart"] as const;

let lineId = 0;
const bot = (key: string, vars?: Vars): Line => ({ id: ++lineId, from: "bot", key, vars });

export function ChatPage() {
  const t = useT();
  const navigate = useNavigate();
  const status = useChatStatus();
  const { location } = usePatientLocation();
  const [allLocations, setAllLocations] = useState(false);
  const city = allLocations ? undefined : cityOf(location);

  const [noticeSeen, setNoticeSeen] = useState(() => {
    try {
      return localStorage.getItem(NOTICE_KEY) === "1";
    } catch {
      return false;
    }
  });
  // The conversation: memory only, gone when the screen closes.
  const [lines, setLines] = useState<Line[]>(() => [bot(msg("Hi! Tell me what's bothering you, in English or Hindi. I'll suggest the right kind of doctor and show who you can book."))]);
  const [sent, setSent] = useState<string[]>([]);
  const [draft, setDraft] = useState("");
  const [thinking, setThinking] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [stage, setStage] = useState<Stage>({ kind: "chatting" });
  const [lastTriage, setLastTriage] = useState<Extract<TriageResult, { kind: "triage" }> | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  const maxChars = status.data?.maxMessageChars ?? 500;

  useEffect(() => {
    const pane = scrollRef.current;
    if (pane && pane.scrollHeight > pane.clientHeight) pane.scrollTo({ top: pane.scrollHeight, behavior: "smooth" });
    else endRef.current?.scrollIntoView?.({ behavior: "smooth", block: "end" });
  }, [lines, thinking, stage, failure]);

  if (status.isLoading) return <Spinner />;
  if (status.data && !status.data.enabled) return <Navigate to="/patient" replace />;

  function acceptNotice() {
    try {
      localStorage.setItem(NOTICE_KEY, "1");
    } catch {
      /* fine: they will see it again next time */
    }
    setNoticeSeen(true);
    setTimeout(() => inputRef.current?.focus(), 0);
  }

  function restart() {
    setLines([bot(msg("Okay, let's start again. What's bothering you?"))]);
    setSent([]);
    setDraft("");
    setFailure(null);
    setLastTriage(null);
    setStage({ kind: "chatting" });
    setAllLocations(false);
    setTimeout(() => inputRef.current?.focus(), 0);
  }

  /** Hands over to normal search, keeping the patient's words in this browser tab only. */
  function goToSearch() {
    try {
      sessionStorage.setItem(SYMPTOM_NOTE_KEY, sent.join(" · ").slice(0, 300));
    } catch {
      /* no storage: search without the note */
    }
    navigate("/patient");
  }

  async function showDoctors(result: Extract<TriageResult, { kind: "triage" }>) {
    const near = await roughLocation(result.visitFor);
    setStage({ kind: "booking", specialty: result.specialty, visitFor: result.visitFor, near });
  }

  async function ask(messages: string[]) {
    setThinking(true);
    setFailure(null);
    try {
      const result = await sendTriage(messages);
      if (result.kind === "emergency") {
        setStage({ kind: "emergency", trigger: result.trigger });
        return;
      }
      setLastTriage(result);
      if (result.followUp) {
        setLines((l) => [...l, bot(FOLLOW_UP_TEXT[result.followUp!])]);
        return;
      }
      const reply: Line[] = [];
      if (result.fallbackReason) reply.push(bot(FALLBACK_TEXT[result.fallbackReason]));
      else reply.push(bot(msg("From what you describe, a {specialty} is the right kind of doctor to see."), { specialty: result.specialty }));
      if (result.urgency === "soon") reply.push(bot(msg("Try to see a doctor within a day or two. If it suddenly gets worse, call 112.")));
      setLines((l) => [...l, ...reply]);
      await showDoctors(result);
    } catch (err) {
      const code = apiErrorCode(err);
      if (code === "CHAT_UNAVAILABLE" || code === "CHAT_BUDGET_REACHED" || code === "CHAT_RATE_LIMIT" || code === "CHAT_NO_DOCTORS") {
        setFailure({ code, message: apiErrorMessage(err), retry: code === "CHAT_UNAVAILABLE" });
      } else {
        setFailure({ code, message: t("Couldn't reach the assistant. Check your connection and try again."), retry: true });
      }
    } finally {
      setThinking(false);
    }
  }

  function submit(text: string) {
    const clean = text.trim();
    if (!clean || thinking || stage.kind !== "chatting") return;
    if (clean.length > maxChars) return;
    const next = [...sent, clean];
    setSent(next);
    setLines((l) => [...l, { id: ++lineId, from: "you", text: clean }]);
    setDraft("");
    void ask(next);
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    submit(draft);
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    // Enter sends; Shift+Enter adds a new line.
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit(draft);
    }
  }

  const canType = noticeSeen && stage.kind === "chatting";
  const empty = sent.length === 0;

  function composer(hero: boolean) {
    return (
      <form onSubmit={onSubmit} aria-label={t("Describe your symptoms")}>
        <div
          className={cx(
            "flex items-end gap-2 bg-surface ring-1 ring-slate-200 transition focus-within:ring-2 focus-within:ring-brand-400",
            hero ? "rounded-3xl p-3 shadow-lift" : "rounded-2xl p-2 shadow-float",
          )}
        >
          <label htmlFor="chat-input" className="sr-only">
            {t("Describe your symptoms")}
          </label>
          <textarea
            id="chat-input"
            ref={inputRef}
            rows={hero ? 2 : 1}
            value={draft}
            maxLength={maxChars}
            disabled={thinking}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder={lastTriage?.followUp ? t("Type your answer…") : t("e.g. fever and headache since yesterday")}
            aria-describedby="chat-count"
            className={cx(
              "max-h-40 flex-1 resize-none border-0 bg-transparent px-2.5 py-2.5 text-ink placeholder:text-slate-400 outline-none focus:outline-none focus-visible:ring-0 focus-visible:ring-offset-0",
              hero ? "min-h-[72px] text-base" : "min-h-[44px] text-[15px]",
            )}
          />
          <Button type="submit" icon="arrowRight" aria-label={t("Send")} disabled={!draft.trim() || thinking} className="shrink-0 !px-3">
            <span className="sr-only sm:not-sr-only">{t("Send")}</span>
          </Button>
        </div>
        <p id="chat-count" className={cx("mt-1 px-1 text-right text-[11px]", draft.length > maxChars - 50 ? "text-danger" : "text-muted")}>
          {t("{n} of {max} characters", { n: draft.length, max: maxChars })}
        </p>
      </form>
    );
  }

  return (
    <div className="flex w-full flex-col gap-4 md:h-[calc(100dvh-7.5rem)] lg:h-[calc(100dvh-5rem)]">
      <div className="flex items-center justify-between gap-2">
        <Link to="/patient" className="inline-flex items-center gap-1 text-sm font-semibold text-muted hover:text-brand-600">
          <Icon name="chevronLeft" className="h-4 w-4" /> {t("Home")}
        </Link>
        {sent.length > 0 && (
          <button type="button" onClick={restart} className="inline-flex items-center gap-1 text-sm font-semibold text-muted hover:text-brand-600">
            <Icon name="reset" className="h-4 w-4" /> {t("Start again")}
          </button>
        )}
      </div>

      <header>
        <h1 className="flex items-center gap-2 text-xl font-extrabold sm:text-2xl">
          <Icon name="sparkles" className="h-5 w-5 text-brand-600" /> {t("Find the right doctor")}
        </h1>
        {/* Always shown in both languages, whatever the app language. */}
        <div className="mt-2 rounded-xl bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900 ring-1 ring-amber-200" data-testid="chat-disclaimer">
          <p lang="en">This is not medical advice. It only helps you choose a doctor.</p>
          <p lang="hi">यह चिकित्सा सलाह नहीं है। यह सिर्फ़ सही डॉक्टर चुनने में मदद करता है।</p>
        </div>
      </header>

      {!noticeSeen ? (
        <Card className="space-y-3 p-5" data-testid="chat-notice">
          <h2 className="text-base font-extrabold">{t("Before you start")}</h2>
          <ul className="list-disc space-y-1.5 pl-5 text-sm text-slate-700">
            <li>{t("This assistant suggests which kind of doctor to see and helps you book. It does not diagnose or suggest medicines.")}</li>
            <li>{t("What you type stays in this screen and is not saved. Only your symptom words, with names and phone numbers removed, are sent to our assistant service.")}</li>
            <li>{t("If something sounds like an emergency, it will tell you to call 112.")}</li>
            <li>{t("Using it is optional. You can always search for a doctor yourself.")}</li>
          </ul>
          <Link to="/privacy" className="inline-block text-sm font-semibold text-brand-600 hover:underline">
            {t("Privacy policy")}
          </Link>
          <div className="flex flex-wrap gap-2">
            <Button icon="check" onClick={acceptNotice}>
              {t("Start")}
            </Button>
            <Link to="/patient">
              <Button variant="secondary" icon="search" tabIndex={-1}>
                {t("Search doctors myself")}
              </Button>
            </Link>
          </div>
        </Card>
      ) : (
        <>
          <div ref={scrollRef} className="space-y-4 md:min-h-0 md:flex-1 md:overflow-y-auto md:pr-2 [scrollbar-color:rgb(203_213_225)_transparent] [scrollbar-width:thin]">
          <div role="log" aria-live="polite" aria-label={t("Conversation")} className={cx("space-y-3", empty && "sr-only")}>
            {lines.map((line) =>
              line.from === "you" ? (
                <div key={line.id} className="flex justify-end">
                  <p className="max-w-[85%] md:max-w-[65%] whitespace-pre-wrap break-words rounded-2xl rounded-br-md bg-brand-600 px-3.5 py-2.5 text-[15px] text-white">
                    <span className="sr-only">{t("You said:")} </span>
                    {line.text}
                  </p>
                </div>
              ) : (
                <div key={line.id} className="flex items-end gap-2">
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-brand-50 text-brand-600" aria-hidden="true">
                    <Icon name="sparkles" className="h-4 w-4" />
                  </span>
                  <p className="max-w-[85%] md:max-w-[65%] rounded-2xl rounded-bl-md bg-surface px-3.5 py-2.5 text-[15px] text-ink shadow-soft ring-1 ring-slate-200/70">
                    <span className="sr-only">{t("Assistant:")} </span>
                    {t(line.key, line.vars ? { ...line.vars, specialty: line.vars.specialty ? t(String(line.vars.specialty)) : "" } : undefined)}
                  </p>
                </div>
              ),
            )}
            {thinking && (
              <div className="flex items-end gap-2" role="status" aria-label={t("The assistant is typing")}>
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-brand-50 text-brand-600" aria-hidden="true">
                  <Icon name="sparkles" className="h-4 w-4" />
                </span>
                <span className="flex gap-1 rounded-2xl rounded-bl-md bg-surface px-4 py-3.5 ring-1 ring-slate-200/70" aria-hidden="true">
                  {[0, 1, 2].map((i) => (
                    <span key={i} className="h-2 w-2 animate-bounce rounded-full bg-slate-400" style={{ animationDelay: `${i * 150}ms` }} />
                  ))}
                </span>
              </div>
            )}
          </div>

          {failure && (
            <Card className="space-y-3 !border-danger/30 p-4" data-testid="chat-error">
              <p role="alert" className="flex items-start gap-2 text-sm font-medium text-danger">
                <Icon name="alert" className="mt-0.5 h-4 w-4 shrink-0" /> {t(failure.message)}
              </p>
              <div className="flex flex-wrap gap-2">
                {failure.retry && (
                  <Button size="sm" icon="reset" onClick={() => void ask(sent)}>
                    {t("Try again")}
                  </Button>
                )}
                <Button size="sm" variant="secondary" icon="search" onClick={goToSearch}>
                  {t("Search doctors instead")}
                </Button>
              </div>
            </Card>
          )}

          {stage.kind === "chatting" && lastTriage?.followUp && !thinking && (
            <button type="button" onClick={() => void showDoctors(lastTriage)} className="text-sm font-semibold text-brand-600 hover:underline">
              {t("Skip and show {specialty} doctors", { specialty: t(lastTriage.specialty) })}
            </button>
          )}

          {stage.kind === "emergency" && <EmergencyCard trigger={stage.trigger} onRestart={restart} />}

          {stage.kind === "booking" && (
            <ChatBooking
              specialty={stage.specialty}
              visitFor={stage.visitFor}
              city={city}
              near={stage.near}
              onShowAllLocations={() => setAllLocations(true)}
            />
          )}

          {canType && empty && (
            <div className="flex flex-col items-center px-1 py-4 text-center md:py-2 lg:py-6" data-testid="chat-welcome">
              <span className="grid h-14 w-14 place-items-center rounded-3xl bg-brand-gradient text-white shadow-glow" aria-hidden="true">
                <Icon name="stethoscope" className="h-7 w-7" />
              </span>
              <h2 className="mt-4 text-2xl font-extrabold text-ink sm:text-3xl">{t("What's bothering you today?")}</h2>
              <p className="mt-2 max-w-xl text-[15px] text-muted">{t("Describe it in your own words, in English or Hindi. I'll suggest the right kind of doctor and show who you can book.")}</p>
              <div className="mt-5 w-full max-w-3xl text-left">{composer(true)}</div>
              <p className="mt-5 mb-3 text-xs font-bold uppercase tracking-wider text-muted" id="starter-label">
                {t("Or start with one of these")}
              </p>
              <div className="grid w-full max-w-3xl grid-cols-1 gap-2.5 text-left sm:grid-cols-2 lg:grid-cols-3" role="group" aria-labelledby="starter-label">
                {STARTERS.map((s, i) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => submit(t(s))}
                    className="group flex items-center gap-3 rounded-2xl bg-surface p-3.5 text-left shadow-soft ring-1 ring-slate-200/70 transition hover:-translate-y-0.5 hover:shadow-lift hover:ring-brand-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-500"
                  >
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-600 transition group-hover:bg-brand-600 group-hover:text-white" aria-hidden="true">
                      <Icon name={STARTER_ICONS[i % STARTER_ICONS.length]} className="h-5 w-5" />
                    </span>
                    <span className="text-sm font-semibold text-ink">{t(s)}</span>
                    <Icon name="arrowRight" className="ml-auto h-4 w-4 shrink-0 text-slate-300 transition group-hover:text-brand-600" aria-hidden="true" />
                  </button>
                ))}
              </div>
            </div>
          )}

          <div ref={endRef} />
          </div>

          {canType && !empty && <div className="sticky bottom-24 z-10 md:static md:shrink-0">{composer(false)}</div>}
        </>
      )}
    </div>
  );
}
