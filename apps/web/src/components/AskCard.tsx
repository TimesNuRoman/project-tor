import { useEffect, useRef, useState } from 'react';
import Icon from './Icon';
import type { ChatAsk } from '../lib/chat';

interface Props {
  ask: ChatAsk;
  /** Вопрос ещё ждёт ответа (ход агента идёт и ждёт этот ответ). */
  active: boolean;
  onAnswer: (text: string) => void;
}

/** Карточка уточняющего вопроса от агента (инструмент ask): варианты, свой ответ, пропуск. */
export default function AskCard({ ask, active, onAnswer }: Props) {
  const [custom, setCustom] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const options = Array.isArray(ask.options) ? ask.options.filter(Boolean) : [];
  const multiple = ask.multiple === true && options.length > 0;
  const answered = !!ask.answer || !!ask.cancelled;

  useEffect(() => {
    if (active && !options.length) inputRef.current?.focus();
  }, [active, options.length]);

  const submit = (text: string) => {
    const t = String(text ?? '').trim();
    if (!t || !active) return;
    setCustom('');
    setSelected([]);
    onAnswer(t);
  };
  const toggle = (o: string) => setSelected((s) => (s.includes(o) ? s.filter((x) => x !== o) : [...s, o]));
  const submitMulti = () => {
    const parts = [...selected, ...(custom.trim() ? [custom.trim()] : [])];
    if (parts.length) submit(parts.join('; '));
  };

  if (answered) {
    return (
      <div className={'ask-card is-done' + (ask.cancelled ? ' is-cancelled' : '')} data-ask={ask.id}>
        <div className="ask-head">
          <Icon name="chat" size={14} />
          <span>Вопрос агенту</span>
          <span className="ask-state">{ask.cancelled ? 'без ответа' : 'отвечено'}</span>
        </div>
        <div className="ask-q">{ask.question}</div>
        {ask.answer ? (
          <div className="ask-answer">
            <Icon name="check" size={13} />
            <span>{ask.answer}</span>
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <div className={'ask-card' + (active ? ' is-active' : ' is-idle')} data-ask={ask.id}>
      <div className="ask-head">
        <Icon name="chat" size={14} />
        <span>{active ? 'Агент спрашивает' : 'Вопрос агенту'}</span>
      </div>
      <div className="ask-q">{ask.question}</div>
      {!active ? <div className="ask-idle-text">Ход уже завершён — вопрос без ответа.</div> : null}
      {options.length ? (
        <div className="ask-opts" role="group" aria-label="Варианты ответа">
          {options.map((o) =>
            multiple ? (
              <button
                key={o}
                type="button"
                className={'ask-opt ask-opt-multi' + (selected.includes(o) ? ' is-on' : '')}
                disabled={!active}
                aria-pressed={selected.includes(o)}
                onClick={() => toggle(o)}
              >
                <span className="ask-opt-mark">{selected.includes(o) ? <Icon name="check" size={12} /> : null}</span>
                <span>{o}</span>
              </button>
            ) : (
              <button key={o} type="button" className="ask-opt" disabled={!active} onClick={() => submit(o)}>
                {o}
              </button>
            )
          )}
        </div>
      ) : null}
      {active ? (
        <form
          className="ask-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (multiple) submitMulti();
            else submit(custom);
          }}
        >
          <input
            ref={inputRef}
            className="ask-input"
            value={custom}
            onChange={(e) => setCustom(e.target.value)}
            placeholder={multiple ? 'Свой вариант (добавится к выбранным)…' : 'Свой ответ…'}
            aria-label="Ответ на вопрос агента"
          />
          <button
            className="ask-send"
            type="submit"
            disabled={multiple ? !selected.length && !custom.trim() : !custom.trim()}
            aria-label="Ответить"
          >
            <Icon name="check" size={14} />
            <span>{multiple ? 'Ответить' : 'Отправить'}</span>
          </button>
          <button
            className="ask-skip"
            type="button"
            onClick={() => submit('(пропущено)')}
            title="Не отвечать — агент решит сам"
          >
            Пропустить
          </button>
        </form>
      ) : null}
    </div>
  );
}
