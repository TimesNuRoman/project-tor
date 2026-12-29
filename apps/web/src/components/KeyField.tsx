import { useState } from 'react';
import { useCloud } from '../lib/cloud';
import Icon from './Icon';

export default function KeyField() {
  const cloud = useCloud();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState('');
  const has = Boolean(cloud.localKey);

  if (!open) {
    return (
      <div className="key-row">
        <Icon name="lock" size={16} />
        <span className={'key-state' + (has ? ' on' : '')}>
          {has ? 'Ключ MiniMax задан' : 'Ключ MiniMax не задан'}
        </span>
        <button className="link" onClick={() => setOpen(true)}>
          {has ? 'изменить' : 'вставить'}
        </button>
      </div>
    );
  }

  return (
    <div className="key-row open">
      <input
        type="password"
        autoFocus
        value={value}
        placeholder="sk-cp-… или sk-api-…"
        onChange={(e) => setValue(e.target.value)}
      />
      <button
        className="link"
        disabled={!value.trim()}
        onClick={() => {
          cloud.setLocalKey(value.trim());
          setValue('');
          setOpen(false);
        }}
      >
        сохранить
      </button>
      <button className="link" onClick={() => setOpen(false)}>
        отмена
      </button>
    </div>
  );
}
