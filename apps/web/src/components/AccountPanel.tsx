import { useState } from 'react';
import { useEditor } from '../state';
import { useCloud } from '../lib/cloud';
import { downloadText } from '../lib/persist';
import { openDesign, saveDesign } from '../lib/designFile';
import { exportHtml, exportSvg } from '@panel/core';
import Icon from './Icon';

export default function AccountPanel() {
  const cloud = useCloud();
  const doc = useEditor((s) => s.doc);
  const commit = useEditor((s) => s.commit);
  const [keyValue, setKeyValue] = useState('');

  const openFile = async () => {
    try {
      const parsed = await openDesign();
      if (!parsed) return;
      commit(parsed, 'open file');
    } catch (e) {
      alert('Не удалось прочитать файл: ' + (e as Error).message);
    }
  };

  return (
    <div className="panel-body">
      <section className="block">
        <div className="block-title">Файл</div>
        <div className="quick-actions">
          <button
            className="quick"
            onClick={() => saveDesign(doc)}
            title="Собственный формат Project Tor"
          >
            <Icon name="download" size={20} />
            .design
          </button>
          <button className="quick" onClick={openFile}>
            <Icon name="folder" size={20} />
            Открыть
          </button>
          <button
            className="quick"
            onClick={() => downloadText('design.html', exportHtml(doc), 'text/html')}
          >
            <Icon name="code" size={20} />
            HTML
          </button>
          <button
            className="quick"
            onClick={() => downloadText('design.svg', exportSvg(doc), 'image/svg+xml')}
          >
            <Icon name="image" size={20} />
            SVG
          </button>
        </div>
        <div className="note">
          Макеты хранятся в этом браузере. Файл .design — собственный формат Project Tor:
          его можно выгрузить, открыть здесь же или отдать кому-то. Старые .pen тоже открываются.
        </div>
      </section>

      <section className="block">
        <div className="block-title">Ключ MiniMax</div>
        <div className="row">
          <input
            type="password"
            value={keyValue}
            placeholder="sk-cp-… или sk-api-…"
            onChange={(e) => setKeyValue(e.target.value)}
          />
          <button
            className="tool"
            disabled={!keyValue}
            onClick={() => {
              void cloud.setProviderKey('minimax', keyValue.trim());
              setKeyValue('');
            }}
          >
            ОК
          </button>
        </div>
        <div className="note">
          Ключ MiniMax хранится в этом браузере и на твоём сервере Project Tor. Остальные
          провайдеры (OpenAI, Claude, Gemini, DeepSeek, OpenRouter, Groq, xAI, свой API) выбираются
          в настройках → ИИ-агент.
        </div>
      </section>
    </div>
  );
}
