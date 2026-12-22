"use client";

import { useState } from "react";
import { importMt5 } from "@/app/actions";

export function ImportForm() {
  const [payload, setPayload] = useState("");
  const [fileName, setFileName] = useState("");

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileName(`${file.name} (${Math.round(file.size / 1024)} KB)`);
    const text = await file.text();
    setPayload(text);
  }

  return (
    <form action={importMt5} className="card">
      <div className="field">
        <label>File report MT5 (.html, .csv, .tsv)</label>
        <input type="file" accept=".html,.htm,.csv,.tsv,.txt" onChange={onFile} />
        {fileName ? <p className="small muted">{fileName}</p> : null}
      </div>

      <div className="field">
        <label>Atau tempel isi file di sini</label>
        <textarea
          name="payload"
          rows={10}
          value={payload}
          onChange={(e) => setPayload(e.target.value)}
          placeholder={"Ticket;Open Time;Type;Size;Item;Price;S/L;T/P;Time;Price;Commission;Swap;Profit\n..."}
          style={{ fontFamily: "ui-monospace, monospace", fontSize: 12 }}
        />
      </div>

      <div className="form-grid">
        <div className="field">
          <label>Label akun (opsional)</label>
          <input name="account" placeholder="Akun utama / 12345678" />
        </div>
      </div>

      <button className="primary" type="submit" disabled={!payload.trim()}>
        Import {payload.trim() ? "sekarang" : ""}
      </button>
    </form>
  );
}
