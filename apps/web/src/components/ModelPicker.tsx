import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import Icon from './Icon';
import { BrandMark, brandOf, shortModel } from './ModelBrand';
import LocalModelsSheet from './LocalModelsSheet';
import { useCloud } from '../lib/cloud';
import { hasKeyForModel, modelNativeName, providerOfModel, providerTitle } from '../lib/providers';
import { bridgeProvider, isBridgeModel, isLocalModel } from '@panel/core';

export default function ModelPicker({ label = true }: { label?: boolean }) {
  const chatModel = useCloud((s) => s.chatModel);
  const cloudModels = useCloud((s) => s.models);
  const models =
    (isLocalModel(chatModel) || isBridgeModel(chatModel)) && !cloudModels.includes(chatModel)
      ? [...cloudModels, chatModel]
      : cloudModels;
  const setModel = useCloud((s) => s.setModel);
  const [menu, setMenu] = useState<{ rect: DOMRect } | null>(null);
  const [localOpen, setLocalOpen] = useState(false);

  useEffect(() => {
    if (!menu) return;
    const close = (e: PointerEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.closest('[data-pick="model"]') || el.closest('.pick-menu'))) return;
      setMenu(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenu(null);
    };
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('keydown', onKey);
    };
  }, [menu]);

  const current = chatModel;
  const currentBrand = brandOf(current);

  return (
    <>
      <button
        className="pick pick-model"
        data-pick="model"
        title={'Модель: ' + current}
        onClick={(e) =>
          setMenu(menu ? null : { rect: e.currentTarget.getBoundingClientRect() })
        }
      >
        <BrandMark brand={currentBrand} size={16} />
        {label ? <span className="pick-label">{shortModel(current)}</span> : null}
        <Icon name="chevronDown" size={14} />
      </button>
      {menu
        ? createPortal(
            <div
              className="pick-menu"
              style={{
                position: 'fixed',
                width: 272,
                left: Math.min(Math.max(12, window.innerWidth - 284), menu.rect.left),
                right: 'auto',
                bottom: Math.max(12, window.innerHeight - menu.rect.top + 10),
                maxHeight: Math.min(520, Math.max(180, menu.rect.top - 22)),
                overflowY: 'auto'
              }}
              onPointerDown={(e) => e.stopPropagation()}
            >
              {models.length === 0 ? (
                <div className="empty">Модели появятся после подключения</div>
              ) : null}
              {models.map((m) => {
                const prov = providerOfModel(m);
                const free = m.startsWith('pollinations/') || isLocalModel(m) || isBridgeModel(m);
                const needsKey = !free && !hasKeyForModel(m);
                const full =
                  isBridgeModel(m)
                    ? bridgeProvider(m) + ' · бесплатно'
                    : prov === 'pollinations'
                      ? modelNativeName(m)
                      : isLocalModel(m)
                        ? 'своя машина'
                        : providerTitle(prov) + ' · ' + modelNativeName(m);
                return (
                  <button
                    key={m}
                    className={m === current ? 'active' : ''}
                    title={m}
                    onClick={() => {
                      setModel(m);
                      setMenu(null);
                    }}
                  >
                    <BrandMark brand={brandOf(m)} size={16} />
                    <span className="pick-model-name">{shortModel(m)}</span>
                    <span className="pick-model-full">{full}</span>
                    {needsKey ? <span className="pick-note">нужен ключ</span> : null}
                  </button>
                );
              })}
              <button
                className="pick-local"
                title="Локальная модель на твоей машине"
                onClick={() => {
                  setMenu(null);
                  setLocalOpen(true);
                }}
              >
                <BrandMark brand="local" size={16} />
                <span className="pick-model-name">Локальная модель</span>
                <span className="pick-model-full">своя машина</span>
              </button>
            </div>,
            document.body
          )
        : null}
      {localOpen ? <LocalModelsSheet onClose={() => setLocalOpen(false)} /> : null}
    </>
  );
}
