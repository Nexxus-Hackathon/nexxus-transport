import { useState } from "react";
import type { FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { LIMITS } from "@app/contract";
import type { Item, ItemStatus } from "@app/contract";
import { api } from "../api";
import { useI18n } from "../i18n";
import { countOpen, formatDateTime } from "../lib/format";

const ITEMS = ["items"];

/**
 * Tela de exemplo: lista, cria e marca itens. Mostra o caminho completo de um dado (contrato, api/, useQuery,
 * estados de carregando, vazio e erro). Troque pelo que o desafio pedir.
 */
export function ItemsPanel() {
  const { t, lang } = useI18n();
  const queryClient = useQueryClient();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");

  const items = useQuery({ queryKey: ITEMS, queryFn: api.getItems });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ITEMS });

  const create = useMutation({
    mutationFn: api.createItem,
    onSuccess: () => {
      setTitle("");
      setDescription("");
      return refresh();
    },
  });

  const setStatus = useMutation({
    mutationFn: ({ id, status }: { id: string; status: ItemStatus }) => api.setItemStatus(id, status),
    onSuccess: refresh,
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!title.trim() || create.isPending) return;
    create.mutate({ title, description });
  }

  const toggle = (item: Item) => setStatus.mutate({ id: item.id, status: item.status === "open" ? "done" : "open" });
  const failure = create.error ?? setStatus.error;
  const counts = items.data ? countOpen(items.data) : null;

  return (
    <section className="panel" aria-labelledby="items-title">
      <div className="panel__head">
        <h2 id="items-title" className="panel__title">{t.itemsTitle}</h2>
        {counts && <span className="panel__note">{t.openCount(counts.open, counts.total)}</span>}
      </div>

      <form className="form" onSubmit={submit}>
        <label className="form__field">
          <span className="form__label">{t.newTitle}</span>
          <input className="form__input" value={title} maxLength={LIMITS.title} onChange={(e) => setTitle(e.target.value)} required />
        </label>
        <label className="form__field">
          <span className="form__label">{t.newDescription}</span>
          <input className="form__input" value={description} maxLength={LIMITS.description} onChange={(e) => setDescription(e.target.value)} />
        </label>
        <button className="button" type="submit" disabled={create.isPending || !title.trim()}>
          {create.isPending ? t.adding : t.add}
        </button>
      </form>
      {failure && <p className="notice notice--bad" role="alert">{failure.message}</p>}

      {items.isPending && <p className="notice">{t.loading}</p>}
      {items.isError && (
        <p className="notice notice--bad" role="alert">
          {t.itemsError}{" "}
          <button className="link" type="button" onClick={() => items.refetch()}>{t.retry}</button>
        </p>
      )}
      {items.data?.length === 0 && <p className="notice">{t.itemsEmpty}</p>}

      <ul className="items">
        {items.data?.map((item) => (
          <li key={item.id} className={`items__row${item.status === "done" ? " items__row--done" : ""}`}>
            <div className="items__text">
              <span className="items__title">{item.title}</span>
              {item.description && <span className="items__description">{item.description}</span>}
              <span className="items__meta">
                {item.status === "done" ? t.statusDone : t.statusOpen} · {formatDateTime(item.createdAt, lang)}
              </span>
            </div>
            <button className="button button--quiet" type="button" disabled={setStatus.isPending} onClick={() => toggle(item)}>
              {item.status === "open" ? t.markDone : t.markOpen}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
