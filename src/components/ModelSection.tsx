"use client";

import { useEffect, useRef, useState } from "react";
import { type Result, saveModel } from "@/app/actions";
import type { DownloadEvent } from "@/app/api/models/route";
import { DEFAULT_MODELS, DOWNLOAD_GB, KNOWN_ONLINE, providerOf, PROVIDERS, SERVICE_DEFAULTS, shortName, WRITING_PRESETS } from "@/lib/models";
import type { PublicModel, Role, Service } from "@/lib/types";
import { EditorForm } from "./EditorForm";
import { postLines } from "./postLines";
import { MODELS_CHANGED } from "./SetupBanner";
import { useModelStatus } from "./useModelStatus";

type Props = { role: Role; title: string; about: string; settings: PublicModel };

export function ModelSection({ role, title, about, settings }: Props) {
  const key = useRef<HTMLInputElement>(null);
  const [values, setValues] = useState(settings);
  const [download, setDownload] = useState<{ model: string; text: string; share?: number } | null>(null);
  const [downloadError, setDownloadError] = useState("");
  const { status, check } = useModelStatus(role);
  const [switching, setSwitching] = useState(false);
  const [freed, setFreed] = useState("");
  const [fits, setFits] = useState<Record<string, string>>({});
  const online = values.service === "online";
  const ollama = values.service === "ollama";
  const provider = online ? providerOf(values.baseUrl) : undefined;
  const models = Object.keys(KNOWN_ONLINE).filter((name) => (!provider || name.startsWith(provider.prefix)) && !(role === "vision" && KNOWN_ONLINE[name].textOnly));

  // Again after switching, freeing memory or coming back, since other programs open and close in between.
  useEffect(() => {
    if (role !== "writing") return;
    const look = () =>
      void (document.visibilityState === "visible" && fetch("/api/memory").then((r) => r.json()).then(({ labels }) => setFits(labels), () => {}));
    look();
    document.addEventListener("visibilitychange", look);
    return () => document.removeEventListener("visibilitychange", look);
  }, [role, freed, settings.model]);

  const field = (name: "baseUrl" | "model" | "fallback" | "context" | "priceIn" | "priceOut") => ({
    name,
    value: values[name],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setValues({ ...values, [name]: e.target.value }),
  });

  function pickService(service: Service) {
    const defaults = service === "ollama" ? DEFAULT_MODELS[role] : SERVICE_DEFAULTS[service];
    const context = service === "server" ? DEFAULT_MODELS[role].context : values.context;
    // Going back to the saved service brings back what was saved.
    setValues(service === settings.service ? settings : { ...values, context, ...defaults, service });
  }

  function pickProvider(name: string) {
    const next = PROVIDERS.find((p) => p.name === name);
    if (!next) return setValues({ ...values, baseUrl: "", model: "" });
    // Going back to the saved service brings back the saved model.
    if (settings.service === "online" && providerOf(settings.baseUrl) === next) return setValues(settings);
    setValues({ ...values, ...KNOWN_ONLINE[next.model], baseUrl: next.baseUrl, model: next.model });
  }

  function pickModel(model: string) {
    setValues({ ...values, ...(online && KNOWN_ONLINE[model.trim()]), model });
  }

  async function save(form: FormData): Promise<Result> {
    const result = await saveModel(form);
    if (result.ok) {
      if (key.current) key.current.value = "";
      window.dispatchEvent(new Event(MODELS_CHANGED));
    }
    return result;
  }

  async function pull(model: string) {
    setDownloadError("");
    setDownload({ model, text: "Starting" });
    try {
      await postLines<DownloadEvent>("/api/models", { role, model }, (event) => {
        if ("error" in event) setDownloadError(event.error);
        else if ("pull" in event) {
          const { status: text, done = 0, total } = event.pull;
          const amount = total ? `${(done / 1e9).toFixed(1)} of ${(total / 1e9).toFixed(1)} GB` : text;
          setDownload({ model, text: amount, share: total ? done / total : undefined });
        }
      });
    } catch {
      setDownloadError("The download was interrupted. Start it again to pick up where it stopped.");
    }
    setDownload(null);
    window.dispatchEvent(new Event(MODELS_CHANGED));
  }

  /** Saves the preset, then downloads its model if it isn't here yet. */
  async function applyPreset({ model, fallback }: (typeof WRITING_PRESETS)[number]) {
    const next = { ...settings, ...DEFAULT_MODELS.writing, model, fallback };
    const form = new FormData();
    form.set("role", role);
    for (const [name, value] of Object.entries(next)) form.set(name, String(value));
    setSwitching(true);
    setDownloadError("");
    const result = await save(form).catch(() => null);
    setSwitching(false);
    if (!result?.ok) return setDownloadError(result?.error ?? "Couldn't reach the app. Check that it's still running.");
    setValues(next);
    if (status && !status.installed.includes(model)) await pull(model);
  }

  async function free() {
    setFreed("");
    const ok = await fetch("/api/models", { method: "DELETE" }).then((r) => r.ok, () => false);
    setFreed(ok ? "Graphics memory freed. The next reply takes longer to start." : "Couldn't reach the app.");
  }

  return (
    <section className="model" aria-labelledby={`${role}-title`}>
      <h2 id={`${role}-title`}>{title}</h2>
      <p className="muted">{about}</p>
      <div className="status">
        <p role="status">
          {!status
            ? "Checking the model"
            : status.active
              ? `Ready: ${shortName(status.active)}${settings.fallback === status.active ? " (the fallback)" : ""}`
              : status.problem}
        </p>
        {status && !status.active && status.missing.length === 0 && settings.service === "ollama" && (
          <button type="button" onClick={check}>
            Check again
          </button>
        )}
        {download ? (
          <>
            <p>
              Downloading {shortName(download.model)}: {download.text}. Keep this page open.
            </p>
            <progress aria-label="Download" value={download.share} />
          </>
        ) : (
          status?.missing.map((model) => (
            <button key={model} type="button" onClick={() => pull(model)}>
              Download {shortName(model)}
              {DOWNLOAD_GB[model] && ` (${DOWNLOAD_GB[model]} GB)`}
            </button>
          ))
        )}
        {downloadError && <p role="alert">{downloadError}</p>}
      </div>
      {role === "writing" && (
        <div className="presets">
          {WRITING_PRESETS.map((preset) => (
            <div key={preset.name}>
              <button
                type="button"
                disabled={switching || download !== null || (ollama && settings.model === preset.model)}
                onClick={() => applyPreset(preset)}
              >
                {settings.model === preset.model ? `Using: ${preset.name}` : preset.name}
              </button>
              <p className="muted">
                {preset.about}
                {status?.missing.includes(preset.model) || (status && !status.installed.includes(preset.model))
                  ? ` ${DOWNLOAD_GB[preset.model]} GB download.`
                  : ""}
              </p>
              {fits[preset.model] && <p>{fits[preset.model]}</p>}
            </div>
          ))}
          <div>
            <button type="button" onClick={free}>
              Free graphics memory now
            </button>
            <p className="muted" role="status">
              {freed || "For a game or another heavy program. Closing the app does this too."}
            </p>
          </div>
        </div>
      )}
      <EditorForm id={1} save={save} saveLabel={`Save ${title.toLowerCase()}`} base="/settings">
        <input type="hidden" name="role" value={role} />
        <label>
          Runs on
          <select name="service" value={values.service} onChange={(e) => pickService(e.target.value as Service)}>
            <option value="ollama">Ollama (free, on your computer)</option>
            <option value="server">llama.cpp or another local server (free)</option>
            <option value="online">Grok, Oathbreaker or another online service (paid)</option>
          </select>
        </label>
        {online && (
          <label>
            Service
            <select value={provider?.name ?? ""} onChange={(e) => pickProvider(e.target.value)}>
              {PROVIDERS.map(({ name }) => (
                <option key={name}>{name}</option>
              ))}
              <option value="">Another one that works like OpenAI</option>
            </select>
          </label>
        )}
        <label>
          Model
          <small>
            {ollama && "The name Ollama knows it by. Installed models are suggested as you type."}
            {values.service === "server" && "Most llama.cpp servers ignore this and use the model they were started with."}
            {online && (provider ? "The suggested models fill in their own prices. For any other model, enter them yourself." : "Enter the name and prices from the service's own site.")}
          </small>
          <input
            {...field("model")}
            required
            list={`${role}-models`}
            spellCheck={false}
            onChange={(e) => pickModel(e.target.value)}
          />
          <datalist id={`${role}-models`}>
            {(online ? models : (status?.installed ?? [])).map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
        </label>
        {ollama && (
          <label>
            Fallback model
            <small>Used when the model above isn&apos;t installed. Can be empty.</small>
            <input {...field("fallback")} list={`${role}-models`} spellCheck={false} />
          </label>
        )}
        <label>
          Address
          <input {...field("baseUrl")} required spellCheck={false} />
        </label>
        <label>
          Memory, in tokens
          <small>
            How much the model can hold at once, reply included. 1,000 tokens is about 750 words.{" "}
            {ollama && "Higher remembers more of a long story, but slows down once the graphics card is full."}
            {values.service === "server" && "Match the context size the server was started with."}
          </small>
          <input {...field("context")} type="number" min="2048" step="1" required />
        </label>
        {online && (
          <>
            <label>
              API key
              <small>
                {settings.hasKey
                  ? "A key is saved. Leave this empty to keep it, unless you change the address."
                  : (provider?.keyHelp ?? "Make a key on the service's own site.")}{" "}
                It stays on this computer and is only sent to the address above.
              </small>
              <input ref={key} name="apiKey" type="password" autoComplete="off" spellCheck={false} />
            </label>
            <label>
              Thinking before answering
              <small>Can help with complicated rules, but costs more and can&apos;t be estimated.</small>
              <select
                name="reasoning"
                value={values.reasoning}
                onChange={(e) => setValues({ ...values, reasoning: e.target.value })}
              >
                {/* Oathbreaker turns "off" into "low", so offering it would mislead. */}
                {!provider?.alwaysThinks && <option value="none">Off</option>}
                <option value="">Let the model decide</option>
                <option value="low">Low</option>
                {!provider?.alwaysThinks && <option value="medium">Medium</option>}
                <option value="high">High</option>
              </select>
            </label>
            <div className="pair">
              <label>
                Price in
                <small>Dollars per million tokens sent.</small>
                <input {...field("priceIn")} type="number" min="0" step="any" required />
              </label>
              <label>
                Price out
                <small>Dollars per million tokens written.</small>
                <input {...field("priceOut")} type="number" min="0" step="any" required />
              </label>
            </div>
          </>
        )}
      </EditorForm>
    </section>
  );
}
