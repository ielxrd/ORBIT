function waitingDisk(){
  return Object.assign(finish(folder(tr("Этот компьютер"))),{waiting:true,cached:true,source:'Поиск дисков…'});
}
function boot() {
  resize();
  const initial=waitingDisk();
  if(typeof hostRequest!=='function')initial.source='Выберите источник';
  show(initial);
  setMode(0);
  if (new URLSearchParams(location.search).get('view') === 'side') {
    setPose({ ...standard(root), yaw: Math.PI / 2 });
  }
  syncPlay();
  if (document.querySelector('meta[name="orbit-safe"]')) {
    setMode(2);
    toast(tr("Запуск без 3D. Доступны список и мозаика."));
    return;
  }
  try {
    render = document.querySelector('meta[name="orbit-native"]') && typeof nativeRenderer==='function'
      ? nativeRenderer() : makeRenderer();
    ready = true;
    scheduleFrame();
  } catch (error) {
    console.error(error);
    setMode(2);
    toast(tr("Не удалось запустить 3D. Проверьте поддержку WebGL 2. Список и мозаика доступны."));
  }
}
window.onresize = () => {
  resize();
  measure();
};
surface.addEventListener('webglcontextlost', (e) => {
  e.preventDefault();
  ready = false;
  toast(tr("Восстанавливаем графику…"));
});
surface.addEventListener('webglcontextrestored', () => {
  render = makeRenderer();
  frame.key = null;
  ready = true;
  scheduleFrame();
});
boot();
if(typeof hostRequest!=='function')sources();
