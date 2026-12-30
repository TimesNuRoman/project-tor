import { useState } from 'react';
import { useCloud } from '../lib/cloud';
import { providerDef, providerTitle } from '../lib/providers';
import Icon from './Icon';

export default function KeyField() {
  const cloud = useCloud();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState('');
  const provider = cloud.activeProvider;
  const def = providerDef(provider);
  const has =
    provider === 'custom'
      ? Boolean(cloud.providerKeys[provider] || cloud.customProvider.baseUrl)
      : Boolean(cloud.providerKeys[provider] ?? (provider === 'minimax' ? cloud.localKey : ''));
  const label = provider === 'custom' ? cloud.customProvider.name || 'Свой API' : providerTitle(provider);

  if (provider === 'custom') {
    return (
      <div className="key-row">
        <Icon name="lock" size={16} />
        <span className={'key-state' + (has ? ' on' : '')}>
          {has ? 'Свой API подключён' : 'Свой API не настроен'}
        </span>
        <span>· в настройках → ИИ-агент</span>
      </div>
    );
  }

  if (!open) {
    return (
      <div className="key-row">
        <Icon name="lock" size={16} />
        <span className={'key-state' + (has ? ' on' : '')}>
          {has ? 'Ключ ' + label + ' задан' : 'Ключ ' + label + ' не задан'}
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
        placeholder={def.keyHint}
        onChange={(e) => setValue(e.target.value)}
      />
      <button
        className="link"
        disabled={!value.trim()}
        onClick={() => {
          void cloud.setProviderKey(provider, value.trim());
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
