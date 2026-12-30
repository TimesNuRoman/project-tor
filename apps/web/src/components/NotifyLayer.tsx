import { useEffect } from 'react';
import Icon from './Icon';
import { answerNotify, unlockAudio, useNotify } from '../lib/notify';

/**
 * Слой уведомлений и звонка от агента: карточка поверх всех экранов
 * (вход/настройки/редактор), звук разблокируется первым касанием.
 */
export default function NotifyLayer() {
  const card = useNotify((s) => s.card);
  const dismiss = useNotify((s) => s.dismissCard);

  useEffect(() => {
    const unlock = () => unlockAudio();
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  useEffect(() => {
    if (!card || card.kind !== 'call') return;
    const prev = document.title;
    document.title = 'Звонок: ' + (card.agent || 'агент') + ' — Project Tor';
    return () => {
      document.title = prev;
    };
  }, [card]);

  if (!card) return null;
  const calling = card.kind === 'call';
  return (
    <div
      className={'ntf-card' + (calling ? ' is-call' : '')}
      data-notify-card={card.kind}
      role="dialog"
      aria-live="assertive"
      aria-label={card.title}
    >
      <div className="ntf-head">
        <span className="ntf-ico">
          <Icon name={calling ? 'phone' : 'bell'} size={20} />
        </span>
        <div className="ntf-text">
          <div className="ntf-title">{card.title}</div>
          {card.body ? <div className="ntf-body">{card.body}</div> : null}
        </div>
        <button
          className="ntf-close"
          data-notify="dismiss"
          title="Скрыть"
          aria-label="Скрыть уведомление"
          onClick={dismiss}
        >
          <Icon name="close" size={16} />
        </button>
      </div>
      <div className="ntf-actions">
        {card.replyPrompt || calling ? (
          <button className="ntf-btn primary" data-notify="answer" onClick={answerNotify}>
            <Icon name="chat" size={16} />
            {calling ? 'Ответить' : 'Ответить в мини-чате'}
          </button>
        ) : null}
        <button className="ntf-btn" data-notify="dismiss" onClick={dismiss}>
          Скрыть
        </button>
      </div>
    </div>
  );
}
