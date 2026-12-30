"use client";

import { Orb } from "@/components/ui/art";
import { ArrowUp, AudioLines } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/status-badge";
import { demoContext, getDemoDataset, type DemoVariant } from "@/lib/demo";
import { asOfLabel, respond, starters, type Reply } from "@/modules/jarvis/respond";

interface Turn {
  question: string;
  reply: Reply;
}

function CitedSources({ reply }: Pick<Turn, "reply">) {
  return (
    <section aria-label="Evidence" className="border-t border-line pt-1">
      <h4 className="font-semibold">How this was calculated</h4>
      <dl className="space-y-2">
        {reply.evidence.map((item, i) => (
          <div key={i}>
            <dt className="text-muted">
              {item.source} · {asOfLabel(item.observedAt)}
            </dt>
            <dd className="tabular-nums">{item.fact}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
export function ReplySummary({ reply }: { reply: Reply }) {
  const summary = reply.summary;
  if (!summary) return <p className="compact-fact">{reply.observation}</p>;
  return (
    <>
      <p>{summary.label}</p>
      <dl className="reply-facts">
        {summary.values.map((m) => (
          <div key={m.label}>
            <dt>{m.label}</dt>
            <dd>{m.value}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}
export function Answer({ question, reply }: Turn) {
  return (
    <article className="answer space-y-2 rounded-lg border border-line bg-surface p-2 [overflow-wrap:anywhere] sm:p-3">
      <h3 className="text-lead font-semibold">{question}</h3>
      <div className="assistant-signature">
        <AudioLines size={19} aria-hidden />
        Assistant
      </div>
      {reply.summary && <ReplySummary reply={reply} />}
      {reply.breakdown && (
        <figure className="report-bars">
          <figcaption>Income and spending · same scale</figcaption>
          {reply.breakdown.map((row) => (
            <div key={row.name}>
              <span>{row.name}</span>
              <div>
                <i style={{ width: row.percent + "%" }} />
              </div>
              <span>{row.amount}</span>
            </div>
          ))}
        </figure>
      )}
      <dl className="space-y-2">
        {[
          ["Observation", reply.observation],
          ["Suggestion", reply.suggestion],
        ].map(([title, body]) => (
          <div key={title}>
            <dt className="mb-0.5 text-caption font-semibold text-primary">{title}</dt>
            <dd>{body}</dd>
          </div>
        ))}
      </dl>
      {reply.insights?.length ? (
        <section className="space-y-1 rounded-md border border-line p-2">
          <h4 className="font-semibold text-primary">Related checks</h4>
          {reply.insights.map((text) => (
            <p key={text}>{text}</p>
          ))}
        </section>
      ) : null}
      <div className="evidence space-y-1 rounded-md bg-sunken p-2 text-caption">
        <h4 className="font-semibold">
          <span className="evidence-heading">How I got this</span>Evidence · As of{" "}
          {asOfLabel(reply.asOf)}
        </h4>
        <p>
          <strong>Assumptions</strong> · {reply.assumptions}
        </p>
        <p>
          <strong>Missing or uncertain data</strong> ·{" "}
          {reply.missing.join(" · ") || "No gaps flagged for this calculation."}
        </p>
        {reply.evidence.length ? <CitedSources reply={reply} /> : <p>No records used.</p>}
      </div>
    </article>
  );
}

export function Chat({ variant }: { variant: DemoVariant }) {
  const [draft, setDraft] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const input = useRef<HTMLInputElement>(null);
  const [ctx] = useState(() => ({ ...demoContext, dataset: getDemoDataset(variant) }));
  function ask(question: string) {
    if (!question.trim()) return;
    const reply = respond(question, ctx, turns[0]?.reply.topic);
    setTurns([{ question: question.trim(), reply }, ...turns].slice(0, 10));
    setDraft("");
    input.current?.focus();
  }
  return (
    <section aria-labelledby="chat-title" className="space-y-2">
      <div className="jarvis-stage rounded-lg p-3">
        <Orb />
        <div className="chat-title">
          <h2 id="chat-title" className="text-title font-semibold">
            Ask Assistant
          </h2>
          <StatusBadge status="success" label="Local-only AI" />
        </div>
        <p id="scope" className="mt-1 text-caption text-muted">
          Rule-based answers from synthetic records. Use demo details only. The last ten questions
          stay in this page’s memory.
        </p>
        <div className="prompt-picks my-2 flex flex-wrap gap-1">
          {starters.map((q) => (
            <Button key={q} variant="secondary" onClick={() => ask(q)}>
              {q}
            </Button>
          ))}
        </div>
        <form
          className="composer flex gap-1"
          onSubmit={(event) => {
            event.preventDefault();
            ask(draft);
          }}
        >
          <input
            ref={input}
            autoComplete="off"
            spellCheck={false}
            aria-label="Question for Assistant"
            aria-describedby="scope"
            maxLength={240}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            className="min-w-0 flex-1 rounded-md border border-muted bg-canvas px-1.5 py-1 placeholder:text-muted"
            placeholder={
              turns[0]?.reply.topic === "purchase" ? "What about ₹2,000?" : "How much can I spend?"
            }
          />
          <Button type="submit" disabled={!draft.trim()}>
            Ask <ArrowUp size={16} aria-hidden />
          </Button>
        </form>
      </div>
      <p role="status" className="sr-only">
        {turns[0]?.reply.observation}
      </p>
      {turns.length > 0 && (
        <div className="flex items-center justify-between">
          <h2 className="font-semibold">Latest answer</h2>
          <Button
            variant="ghost"
            onClick={() => {
              setTurns([]);
              setDraft("");
              input.current?.focus();
            }}
          >
            Clear chat
          </Button>
        </div>
      )}
      {turns.map((turn, i) => (
        <Answer key={turns.length - i + "-" + turn.question} {...turn} />
      ))}
    </section>
  );
}
