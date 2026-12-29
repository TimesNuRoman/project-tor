/**
 * Клавиатура на телефоне (iOS Safari) не сжимает layout viewport: меняется
 * только visualViewport — высота (vv.height) и сдвиг страницы (vv.offsetTop).
 * Из-за этого экран высотой 100dvh и панель агента остаются в координатах
 * layout-вьюпорта, а Safari уводит видимую область вниз — панель с полем
 * ввода прячется за клавиатурой/за верхним краем.
 *
 * Держим .app ровно по видимой области: пишем --vv-h и --vv-top в :root,
 * пока клавиатура открыта или страницу сдвинули. Без клавиатуры переменные
 * снимаются — остаётся обычный 100dvh (десктоп и Android не меняются).
 */
export function installViewportSync(): () => void {
  const root = document.documentElement;
  const vv = window.visualViewport;

  const clear = () => {
    root.style.removeProperty('--vv-h');
    root.style.removeProperty('--vv-top');
    root.classList.remove('kbd-open');
  };

  const apply = () => {
    if (!vv || vv.scale > 1.05) {
      clear();
      return;
    }
    const h = vv.height;
    const top = Math.max(0, vv.offsetTop);
    // Клавиатура открыта, если видимая область стала заметно меньше layout-вьюпорта
    // (iOS) или если Safari сдвинул видимую область вниз (пан при фокусе в поле).
    const shrunk =
      document.documentElement.clientHeight - h > 100 || window.innerHeight - h > 100;
    const panned = top > 20;
    if (!shrunk && !panned) {
      clear();
      return;
    }
    root.style.setProperty('--vv-h', Math.round(h * 100) / 100 + 'px');
    root.style.setProperty('--vv-top', Math.round(top * 100) / 100 + 'px');
    root.classList.add('kbd-open');
  };

  const timers: number[] = [];
  // Клавиатура появляется/уезжает с анимацией — пересчитываем ещё пару раз после события.
  const late = () => {
    apply();
    timers.push(window.setTimeout(apply, 120));
    timers.push(window.setTimeout(apply, 360));
  };

  apply();
  window.addEventListener('resize', apply);
  window.addEventListener('scroll', apply, { passive: true });
  window.addEventListener('orientationchange', late);
  if (vv) {
    vv.addEventListener('resize', apply);
    vv.addEventListener('scroll', apply);
  }
  document.addEventListener('focusin', late);
  document.addEventListener('focusout', late);

  return () => {
    timers.forEach((t) => window.clearTimeout(t));
    window.removeEventListener('resize', apply);
    window.removeEventListener('scroll', apply);
    window.removeEventListener('orientationchange', late);
    if (vv) {
      vv.removeEventListener('resize', apply);
      vv.removeEventListener('scroll', apply);
    }
    document.removeEventListener('focusin', late);
    document.removeEventListener('focusout', late);
    clear();
  };
}
