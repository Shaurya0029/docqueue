import type React from "react";
import { Icon } from "../../../components/icons";
import { Card, cx } from "../../../components/ui";
import { useT } from "../../../lib/i18n";
import type { EmergencyTrigger } from "./chatApi";
import { EMERGENCY_NUMBER, MENTAL_HEALTH_HELPLINE } from "./helplines";

/** Stops the chat: no doctor list, no booking, just the way to get help now. */
export function EmergencyCard({ trigger, onRestart }: { trigger: EmergencyTrigger; onRestart: () => void }) {
  const t = useT();

  if (trigger === "self_harm") {
    return (
      <div data-testid="self-harm-card">
      <Card className="space-y-4 !border-accent-200 p-5">
        <div role="alert" className="space-y-2">
          <h2 className="flex items-center gap-2 text-lg font-extrabold text-ink">
            <Icon name="heart" className="h-5 w-5 text-accent-600" /> {t("You don't have to go through this alone")}
          </h2>
          <p className="text-[15px] leading-relaxed text-slate-700">
            {t("Thank you for telling me. Talking to someone can help right now. {name} is free, confidential and open 24 hours, in many languages.", { name: MENTAL_HEALTH_HELPLINE.name })}
          </p>
          <p className="text-sm font-semibold text-danger">{t("If you or someone else is in immediate danger, call {number} now.", { number: EMERGENCY_NUMBER })}</p>
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          <CallLink number={MENTAL_HEALTH_HELPLINE.number}>
            {t("Call {name} {number}", { name: MENTAL_HEALTH_HELPLINE.name, number: MENTAL_HEALTH_HELPLINE.number })}
          </CallLink>
          <CallLink number={EMERGENCY_NUMBER} danger>
            {t("Call {number}", { number: EMERGENCY_NUMBER })}
          </CallLink>
        </div>
        <p className="text-xs text-muted">{t("Also: {number}", { number: MENTAL_HEALTH_HELPLINE.alt })}</p>
        <RestartLink onRestart={onRestart} />
      </Card>
      </div>
    );
  }

  return (
    <div data-testid="emergency-card">
    <Card className="space-y-4 !border-danger/40 bg-danger-soft p-5">
      <div role="alert" className="space-y-2">
        <h2 className="flex items-center gap-2 text-lg font-extrabold text-danger">
          <Icon name="alert" className="h-5 w-5" /> {t("This may be an emergency")}
        </h2>
        <p className="text-base font-bold text-ink">{t("Call {number} or go to the nearest emergency room now.", { number: EMERGENCY_NUMBER })}</p>
        <p className="text-sm text-slate-700">{t("Don't wait for an appointment. If you can, ask someone to stay with you.")}</p>
      </div>
      <CallLink number={EMERGENCY_NUMBER} danger>
        {t("Call {number}", { number: EMERGENCY_NUMBER })}
      </CallLink>
      <RestartLink onRestart={onRestart} />
    </Card>
    </div>
  );
}

function RestartLink({ onRestart }: { onRestart: () => void }) {
  const t = useT();
  return (
    <button type="button" onClick={onRestart} className="text-sm font-semibold text-muted underline-offset-2 hover:text-brand-700 hover:underline">
      {t("This isn't an emergency: start again")}
    </button>
  );
}

/** A real tel: link styled as a large button (tap to call on phones). */
function CallLink({ number, danger, children }: { number: string; danger?: boolean; children: React.ReactNode }) {
  return (
    <a
      href={`tel:${number}`}
      className={cx(
        "inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl px-5 py-2.5 text-base font-semibold shadow-glow transition hover:brightness-105 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500",
        danger ? "bg-danger text-white" : "bg-brand-gradient text-white",
      )}
    >
      <Icon name="phone" className="h-[18px] w-[18px]" />
      {children}
    </a>
  );
}
