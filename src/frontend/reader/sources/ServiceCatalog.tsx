import { ArrowRight, ChevronLeft, ExternalLink, Search } from "lucide-react";
import { useState } from "react";
import { importGuides, services } from "../../../shared/source-catalog";
import { apiPost } from "../../utils/api";
import type { Suggestion } from "./links";

type Service = (typeof services)[number];
export function ServiceCatalog({
  connected,
  canConnect,
  suggestion,
  choose,
}: {
  canConnect: boolean;
  suggestion?: Suggestion;
  connected: () => void;
  choose: (action: "link" | "note" | "file") => void;
}) {
  const [filter, setFilter] = useState("All");
  const [query, setQuery] = useState("");
  const [service, setService] = useState<Service | undefined>(() =>
    canConnect ? services.find((item) => item.id === suggestion?.service) : undefined,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  function matches(item: { name: string; category: string }) {
    return (item.name + " " + item.category).toLowerCase().includes(query.trim().toLowerCase());
  }
  const accounts = !canConnect || filter === "Bring a copy" ? [] : services.filter(matches);
  const imports = filter === "Accounts" ? [] : importGuides.filter(matches);
  if (service) {
    const field = "field" in service ? service.field : "";
    return (
      <div className="connect">
        <button
          className="under"
          type="button"
          disabled={busy}
          onClick={() => {
            setService(undefined);
            setError("");
          }}
        >
          <ChevronLeft /> All services
        </button>
        <h2>Connect {service.name}</h2>
        <p>{service.scope}. Only connect an account if you’re allowed to use its content here.</p>
        <a href={service.setup} className="under" target="_blank" rel="noreferrer">
          Get access in {service.name} <ExternalLink />
        </a>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const form = e.currentTarget;
            const fields = new FormData(form);
            setBusy(true);
            setError("");
            try {
              await apiPost("/reader/accounts", {
                service: service.id,
                scope: fields.get("scope") || "",
                label: fields.get("label") || "",
                token: fields.get("token"),
              });
              form.reset();
              connected();
            } catch (e) {
              setError(
                String(e).includes("503")
                  ? "Secure storage is unavailable. Please try again later."
                  : "Couldn’t verify access. Check the key, selection and read permissions.",
              );
            } finally {
              setBusy(false);
            }
          }}
        >
          {field && (
            <label>
              {field}
              <input
                name="scope"
                defaultValue={service.id === suggestion?.service ? suggestion.scope : ""}
                type="text"
                required={!field.includes("optional")}
                maxLength={500}
                autoComplete="off"
              />
            </label>
          )}
          <label>
            {service.key}
            <input type="password" autoComplete="new-password" required minLength={6} maxLength={4096} name="token" />
          </label>
          <label>
            Display name (optional)
            <input name="label" type="text" placeholder={service.name} maxLength={100} />
          </label>
          <small>
            Primer reads a sample to check access, then stores the key encrypted. Daily checks start off. Disconnecting
            removes the saved key.
          </small>
          <button type="submit" className="action" disabled={busy}>
            {busy ? "Checking access…" : "Check and connect"} <ArrowRight />
          </button>
          {error && <p role="alert">{error}</p>}
        </form>
      </div>
    );
  }
  return (
    <div className="connect">
      <h2>Find a service</h2>
      <label className="finder">
        <Search />
        <input
          type="search"
          placeholder="Search apps, books, school…"
          aria-label="Search services"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>
      {canConnect && (
        <div className="choice">
          {["All", "Accounts", "Bring a copy"].map((name) => (
            <button type="button" aria-pressed={filter === name} key={name} onClick={() => setFilter(name)}>
              {name}
            </button>
          ))}
        </div>
      )}
      {imports.length > 0 && (
        <>
          <h3>Bring a copy</h3>
          <small>Choose what to share. No account access needed.</small>
          {imports.map((item) => (
            <button className="directory-item" key={item.name} type="button" onClick={() => choose(item.mode)}>
              <span>
                <strong>{item.name}</strong>
                <small>{item.detail}</small>
              </span>
              <ArrowRight />
            </button>
          ))}
        </>
      )}
      {accounts.length > 0 && (
        <>
          <h3>Connect an account</h3>
          <small>These services support a private access key.</small>
          {accounts.map((item) => (
            <button
              className="directory-item"
              key={item.id}
              type="button"
              onClick={() => {
                setService(item);
                window.scrollTo(0, 0);
              }}
            >
              <span>
                <strong>{item.name}</strong>
                <small>{item.scope}</small>
              </span>
              <ArrowRight />
            </button>
          ))}
        </>
      )}
      {!accounts.length && !imports.length && (
        <p>
          Try the name of another app, or{" "}
          <button type="button" className="under" onClick={() => choose("note")}>
            paste a selection
          </button>
          .
        </p>
      )}
    </div>
  );
}
