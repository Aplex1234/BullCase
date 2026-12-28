"use client";
import { useEffect, useRef, useState } from "react";
import Add from "@carbon/icons-react/es/Add.js";
import Close from "@carbon/icons-react/es/Close.js";
import { prepareResearchConversation } from "../lib/research-chat";
import { readResearchResponse } from "../lib/research-stream";
import { Button } from "./BullCasePrimitives";
import { ResearchAnswer } from "./ResearchAnswer";

type Provider = "openrouter" | "groq" | "google";
type Connection = { key: string; model: string };
type Source = { id: string; title: string; url: string; date: string | null };
type Message = { role: "user" | "assistant"; content: string; sources?: Source[] };
const CONNECTIONS_KEY = "bullcase-ai-connections";
function loadConnections(): Partial<Record<Provider, Connection>> {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(CONNECTIONS_KEY) ?? "{}") as Partial<Record<Provider, Connection>>;
    return Object.fromEntries(Object.entries(parsed).filter(([name, value]) => name in names && typeof value?.key === "string" && typeof value?.model === "string"));
  } catch { return {}; }
}
function rememberConnections(connections: Partial<Record<Provider, Connection>>) {
  try {
    if (Object.keys(connections).length) window.localStorage.setItem(CONNECTIONS_KEY, JSON.stringify(connections));
    else window.localStorage.removeItem(CONNECTIONS_KEY);
  } catch { /* The key still works for this visit. */ }
}
const names = { openrouter: "OpenRouter", groq: "Groq", google: "Google AI Studio" };
const defaults = { openrouter: "", groq: "openai/gpt-oss-120b", google: "" };
function safeSource(source: Source) {
  try { const url = new URL(source.url); return url.protocol === "https:" && (url.hostname === "sec.gov" || url.hostname.endsWith(".sec.gov")); } catch { return false; }
}

export function AIResearchView({ ticker, companyName = ticker }: { ticker: string; companyName?: string }) {
  const displayName = companyName.replace(/,?\s+(?:incorporated|inc\.?|corporation|corp\.?|limited|ltd\.?|plc)\s*$/i, "").trim() || companyName;
  const [messages, setMessages] = useState<Message[]>([]);
  const [question, setQuestion] = useState("");
  const [provider, setProvider] = useState<Provider>("openrouter");
  const [keys, setKeys] = useState<Partial<Record<Provider, Connection>>>({});
  const [draftProvider, setDraftProvider] = useState<Provider>("openrouter");
  const [draftKey, setDraftKey] = useState("");
  const [draftModel, setDraftModel] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [remember, setRemember] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [pending, setPending] = useState("");
  const [streamed, setStreamed] = useState("");
  const [server, setServer] = useState<{ provider: Provider; configured: boolean; model?: string; scope?: "account" | "shared" | null } | null>(null);
  const active = useRef<AbortController | null>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const connection = keys[provider];
  const ready = !!connection || (server?.provider === provider && server.configured);
  const prompts = [
    { label: "Growth", question: `How has ${displayName}'s revenue grown over the last three years?` },
    { label: "Profitability", question: `What changed in ${displayName}'s operating margins?` },
    { label: "Cash flow", question: `How well does ${displayName} turn its earnings into free cash flow?` },
    { label: "Risk", question: `What are the most important disclosed risks for ${displayName}?` },
  ];
  useEffect(() => () => active.current?.abort(), []);
  useEffect(() => {
    const saved = loadConnections();
    const first = Object.keys(saved)[0] as Provider | undefined;
    if (!first) return;
    setKeys(saved); setProvider(first); setRemember(true);
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    void fetch(`/api/v1/companies/${encodeURIComponent(ticker)}/research?provider=${provider}`, { cache: "no-store", signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]) })
      .then(async response => { if (!response.ok) throw new Error(); const result = await response.json(); if (!controller.signal.aborted) setServer({ provider, configured: result.configured === true, model: result.model, scope: result.scope }); })
      .catch(() => { if (!controller.signal.aborted) setServer({ provider, configured: false }); });
    return () => controller.abort();
  }, [ticker, provider]);
  useEffect(() => { if (log.current) log.current.scrollTop = log.current.scrollHeight; }, [messages, busy, streamed]);
  function openSettings() { setDraftProvider(provider); setDraftKey(keys[provider]?.key ?? ""); setDraftModel(keys[provider]?.model ?? defaults[provider]); setShowKey(false); dialog.current?.showModal(); }
  function closeSettings() { dialog.current?.close(); setDraftKey(""); setShowKey(false); }
  function reset() { active.current?.abort(); active.current = null; setBusy(false); setPending(""); setMessages([]); setError(""); setNotice(""); setQuestion(""); composer.current?.focus(); }
  async function send() {
    if (!question.trim() || active.current) return;
    if (!ready) { openSettings(); return; }
    const controller = new AbortController(); active.current = controller;
    const submitted = question.trim();
    setBusy(true); setPending(submitted); setStreamed(""); setError(""); setNotice(""); setQuestion("");
    try {
      const conversation = prepareResearchConversation(messages, submitted);
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(75000)]);
      const response = await fetch(`/api/v1/companies/${encodeURIComponent(ticker)}/research?provider=${provider}`, {
        method: "POST", headers: { "Content-Type": "application/json", Accept: "application/x-ndjson" }, cache: "no-store",
        signal,
        body: JSON.stringify({ messages: conversation.messages, ...(connection ? { connection } : {}) }),
      });
      const result = await readResearchResponse(response, signal, answer => { if (active.current === controller) setStreamed(answer); });
      if (controller.signal.aborted) return;
      setMessages([...messages, { role: "user", content: submitted }, { role: "assistant", content: result.answer, sources: result.sources }]);
      if (result.truncated) setNotice("Answer length limit reached. Ask a focused follow-up.");
      else if (conversation.omittedMessages) setNotice("Only recent exchanges were included in this answer.");
    } catch (reason) {
      if (!controller.signal.aborted) { setQuestion(submitted); setError(reason instanceof Error && reason.name !== "TimeoutError" && reason.name !== "SyntaxError" ? reason.message : "The request timed out or was interrupted. Try again."); }
    } finally { if (active.current === controller) { setBusy(false); setPending(""); active.current = null; composer.current?.focus(); } }
  }
  function stop(event: { preventDefault(): void }) { event.preventDefault(); active.current?.abort(); active.current = null; setQuestion(pending); setPending(""); setBusy(false); setNotice("Response stopped."); }
  function saveKey(event: React.FormEvent) {
    event.preventDefault();
    const next = { ...keys, [draftProvider]: { key: draftKey.trim(), model: draftModel.trim() } };
    setKeys(next); rememberConnections(remember ? next : {});
    setProvider(draftProvider); setError(""); closeSettings(); composer.current?.focus();
  }
  function removeKey() {
    const next = { ...keys };
    delete next[draftProvider];
    setKeys(next); rememberConnections(remember ? next : {}); setDraftKey("");
  }
  const answer = (content: string, sources: Source[] = []) => <article className="message assistant">
    <ResearchAnswer content={content} />
    {sources.some(safeSource) && <p className="message-sources">{sources.filter(safeSource).map(source => <a key={source.id} href={source.url} target="_blank" rel="noreferrer">{source.id}: {source.title}</a>)}</p>}
  </article>;

  return <div className="ask">
    <div className="section-heading"><h2>Ask about {displayName}</h2>{messages.length > 0 && <Button quiet renderIcon={Add} onClick={reset}>New chat</Button>}</div>
    <div className="ask-log" ref={log} role="log" aria-label="Research conversation" aria-live="polite" aria-busy={busy}>
      {!messages.length && !busy && <div className="ask-empty">
        <p>Answers use only this company&rsquo;s SEC financials and disclosed risks, with links back to the filings.{!ready && " You\u2019ll need your own API key from OpenRouter, Groq or Google."}</p>
        <ul>{prompts.map(prompt => <li key={prompt.label}><button type="button" onClick={() => { setQuestion(prompt.question); setError(""); composer.current?.focus(); }}>{prompt.question}</button></li>)}</ul>
      </div>}
      {messages.map((message, index) => message.role === "user"
        ? <article key={index} className="message user"><p>{message.content}</p></article>
        : <div key={index}>{answer(message.content, message.sources)}</div>)}
      {busy && <><article className="message user"><p>{pending}</p></article>{streamed ? answer(streamed) : <p className="ask-thinking" role="status">Reading the filings&hellip;</p>}</>}
    </div>
    {error && <div className="notice notice-error" role="alert"><p>{error}</p></div>}
    {notice && <p className="fine-print" role="status">{notice}</p>}
    <form className="composer" onSubmit={event => { event.preventDefault(); void send(); }}>
      <label className="visually-hidden" htmlFor="research-question">Ask about {displayName}</label>
      <textarea ref={composer} id="research-question" value={question} maxLength={2000} rows={2} disabled={busy} onChange={event => setQuestion(event.target.value)} onKeyDown={event => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void send(); } }} placeholder={`Ask about ${displayName}\u2026`} />
      <div>
        <button className="text-button" type="button" onClick={openSettings} disabled={busy}>{ready ? `${names[provider]} settings` : "Add an API key"}</button>
        {busy ? <button type="button" className="button" onClick={stop}>Stop</button> : <button className="button" type="submit" disabled={!question.trim()}>Ask</button>}
      </div>
    </form>
    <dialog className="dialog" ref={dialog} onCancel={() => { setDraftKey(""); setShowKey(false); }} aria-labelledby="research-key-title">
      <header><h2 id="research-key-title">Connect an AI provider</h2><button type="button" className="icon-button" onClick={closeSettings} aria-label="Close"><Close size={20} /></button></header>
      <form onSubmit={saveKey}>
        <label htmlFor="research-provider">Provider</label>
        <select id="research-provider" value={draftProvider} onChange={event => { const next = event.target.value as Provider; setDraftProvider(next); setDraftKey(keys[next]?.key ?? ""); setDraftModel(keys[next]?.model ?? defaults[next]); setShowKey(false); }}><option value="openrouter">OpenRouter</option><option value="groq">Groq</option><option value="google">Google AI Studio</option></select>
        <div className="label-row"><label htmlFor="research-api-key">API key</label><a href={draftProvider === "openrouter" ? "https://openrouter.ai/settings/keys" : draftProvider === "groq" ? "https://console.groq.com/keys" : "https://aistudio.google.com/api-keys"} target="_blank" rel="noreferrer">Get a key</a></div>
        <div className="key-input"><input id="research-api-key" type={showKey ? "text" : "password"} autoComplete="off" spellCheck={false} value={draftKey} minLength={12} maxLength={512} required onChange={event => setDraftKey(event.target.value)} /><button type="button" className="quiet-button" onClick={() => setShowKey(value => !value)}>{showKey ? "Hide" : "Show"}</button></div>
        <label htmlFor="research-model">Model{draftProvider === "openrouter" ? " (optional)" : ""}</label>
        <input id="research-model" value={draftModel} maxLength={150} required={draftProvider !== "openrouter"} placeholder={draftProvider === "openrouter" ? "Your OpenRouter default" : draftProvider === "google" ? "Gemini model ID" : "Model ID"} autoComplete="off" spellCheck={false} onChange={event => setDraftModel(event.target.value)} />
        <label className="check"><input type="checkbox" checked={remember} onChange={event => setRemember(event.target.checked)} />Remember keys in this browser</label>
        <p className="fine-print">{remember ? "Keys are stored unencrypted in this browser, so only do this on your own computer." : "Keys are forgotten when you leave this page."} Questions go to {names[draftProvider]}, which may charge you.</p>
        <div className="button-row"><button className="button" type="submit">Save</button>{keys[draftProvider] && <Button quiet onClick={removeKey}>Remove key</Button>}</div>
      </form>
    </dialog>
  </div>;
}
