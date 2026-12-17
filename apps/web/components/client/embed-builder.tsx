"use client";

import { useState } from "react";
import { actionUrl, apiPost } from "./api";
import { ChannelSelect, type MetaLite } from "./pickers";
import { toast } from "./toast";

interface Field {
  name: string;
  value: string;
  inline: boolean;
}

const isUrl = (s: string) => /^https?:\/\/\S+$/.test(s);

export function EmbedBuilder({ guildId, meta }: { guildId: string; meta: MetaLite | null }) {
  const [channelId, setChannelId] = useState<string | null>(null);
  const [content, setContent] = useState("");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [color, setColor] = useState("#8b5cf6");
  const [url, setUrl] = useState("");
  const [author, setAuthor] = useState("");
  const [footer, setFooter] = useState("");
  const [image, setImage] = useState("");
  const [thumbnail, setThumbnail] = useState("");
  const [timestamp, setTimestamp] = useState(false);
  const [fields, setFields] = useState<Field[]>([]);
  const [busy, setBusy] = useState(false);

  const hasEmbed = !!(title || description || fields.length || image || author || footer);

  function embed() {
    const e: Record<string, unknown> = { color: parseInt(color.slice(1), 16) };
    if (title) e.title = title;
    if (description) e.description = description;
    if (isUrl(url)) e.url = url;
    if (author) e.author = { name: author };
    if (footer) e.footer = { text: footer };
    if (isUrl(image)) e.image = { url: image };
    if (isUrl(thumbnail)) e.thumbnail = { url: thumbnail };
    if (timestamp) e.timestamp = new Date().toISOString();
    const f = fields.filter((x) => x.name && x.value);
    if (f.length) e.fields = f;
    return e;
  }

  async function send() {
    if (!channelId) return toast("Choisis un salon.", "error");
    if (!content && !hasEmbed) return toast("Le message est vide.", "error");
    setBusy(true);
    const res = await apiPost<{ url?: string }>(actionUrl(guildId), { action: "message.send", input: { channelId, content: content || undefined, embeds: hasEmbed ? [embed()] : undefined } });
    setBusy(false);
    if (!res.ok) return toast(res.error ?? "Échec", "error");
    toast("Message envoyé.");
  }

  const input = (id: string, label: string, value: string, set: (v: string) => void, placeholder?: string) => (
    <div>
      <label className="label" htmlFor={id}>{label}</label>
      <input id={id} className="input" value={value} placeholder={placeholder} onChange={(e) => set(e.target.value)} />
    </div>
  );

  return (
    <div className="grid gap-6 xl:grid-cols-2">
      <div className="space-y-3">
        <div>
          <label className="label" htmlFor="eb-channel">Salon</label>
          <ChannelSelect id="eb-channel" meta={meta} kinds={["text", "announcement"]} value={channelId} onChange={setChannelId} />
        </div>
        <div>
          <label className="label" htmlFor="eb-content">Message (hors embed)</label>
          <textarea id="eb-content" className="input min-h-16" maxLength={2000} value={content} onChange={(e) => setContent(e.target.value)} />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {input("eb-title", "Titre", title, setTitle)}
          <div>
            <label className="label" htmlFor="eb-color">Couleur</label>
            <div className="flex gap-2">
              <input type="color" aria-label="Couleur" className="h-9 w-12 rounded border border-line bg-transparent" value={color} onChange={(e) => setColor(e.target.value)} />
              <input id="eb-color" className="input mono" value={color} onChange={(e) => /^#[0-9a-fA-F]{0,6}$/.test(e.target.value) && setColor(e.target.value)} />
            </div>
          </div>
        </div>
        <div>
          <label className="label" htmlFor="eb-desc">Description</label>
          <textarea id="eb-desc" className="input min-h-28" maxLength={4096} value={description} onChange={(e) => setDescription(e.target.value)} />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {input("eb-author", "Auteur", author, setAuthor)}
          {input("eb-url", "Lien du titre", url, setUrl, "https://")}
          {input("eb-image", "Image", image, setImage, "https://…png")}
          {input("eb-thumb", "Miniature", thumbnail, setThumbnail, "https://…png")}
          {input("eb-footer", "Pied de page", footer, setFooter)}
          <label className="flex items-center gap-2 pt-5 text-sm"><input type="checkbox" checked={timestamp} onChange={(e) => setTimestamp(e.target.checked)} /> Horodatage</label>
        </div>
        <div>
          <p className="label">Champs ({fields.length}/25)</p>
          <div className="space-y-2">
            {fields.map((f, i) => (
              <div key={i} className="grid gap-2 sm:grid-cols-[1fr_2fr_auto_auto]">
                <input aria-label="Nom du champ" className="input" placeholder="Nom" value={f.name} onChange={(e) => setFields(fields.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
                <input aria-label="Valeur du champ" className="input" placeholder="Valeur" value={f.value} onChange={(e) => setFields(fields.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))} />
                <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={f.inline} onChange={(e) => setFields(fields.map((x, j) => (j === i ? { ...x, inline: e.target.checked } : x)))} /> En ligne</label>
                <button type="button" className="btn btn-ghost btn-sm" aria-label="Retirer le champ" onClick={() => setFields(fields.filter((_, j) => j !== i))}>✕</button>
              </div>
            ))}
          </div>
          <button type="button" className="btn btn-sm mt-2" disabled={fields.length >= 25} onClick={() => setFields([...fields, { name: "", value: "", inline: false }])}>+ Champ</button>
        </div>
        <button type="button" className="btn btn-primary" disabled={busy} onClick={send}>{busy ? "Envoi…" : "Envoyer"}</button>
      </div>

      <div>
        <p className="label">Aperçu</p>
        <div className="rounded-lg bg-[#313338] p-4 text-[15px] text-[#dbdee1]">
          <div className="flex gap-3">
            <div className="grid size-10 shrink-0 place-items-center rounded-full bg-accent font-bold text-white">K</div>
            <div className="min-w-0 flex-1">
              <p className="font-medium text-white">Kami <span className="ml-1 rounded bg-[#5865f2] px-1 text-[10px] text-white">APP</span></p>
              {content ? <p className="whitespace-pre-wrap break-words">{content}</p> : null}
              {hasEmbed ? (
                <div className="mt-1 flex max-w-lg rounded bg-[#2b2d31]" style={{ borderLeft: `4px solid ${color}` }}>
                  <div className="min-w-0 flex-1 p-3">
                    {author ? <p className="text-sm font-semibold text-white">{author}</p> : null}
                    {title ? <p className={`font-semibold ${isUrl(url) ? "text-[#00a8fc]" : "text-white"}`}>{title}</p> : null}
                    {description ? <p className="mt-1 whitespace-pre-wrap break-words text-sm">{description}</p> : null}
                    {fields.length ? (
                      <div className="mt-2 grid grid-cols-3 gap-2">
                        {fields.map((f, i) => (
                          <div key={i} className={f.inline ? "col-span-1" : "col-span-3"}>
                            <p className="text-sm font-semibold text-white">{f.name}</p>
                            <p className="whitespace-pre-wrap break-words text-sm">{f.value}</p>
                          </div>
                        ))}
                      </div>
                    ) : null}
                    {isUrl(image) ? <img src={image} alt="" className="mt-2 max-h-64 rounded" /> : null}
                    {footer || timestamp ? <p className="mt-2 text-xs text-[#949ba4]">{footer}{footer && timestamp ? " • " : ""}{timestamp ? "Aujourd'hui" : ""}</p> : null}
                  </div>
                  {isUrl(thumbnail) ? <img src={thumbnail} alt="" className="m-3 size-20 rounded object-cover" /> : null}
                </div>
              ) : null}
            </div>
          </div>
        </div>
        <p className="mt-2 text-xs text-muted">Les images externes peuvent être bloquées par la politique de sécurité du dashboard ; elles s'afficheront normalement sur Discord.</p>
      </div>
    </div>
  );
}
