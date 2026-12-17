const settings={spiral:false,attractor:true,brightSky:false,fps:60,resolution:1,autoUSB:true,watch:true,cache:true,slow:false};
try{
 const saved=JSON.parse(localStorage.getItem('orbit2.settings')||'{}');
 for(const k of Object.keys(settings))if(typeof settings[k]==='boolean'&&typeof saved[k]==='boolean')settings[k]=saved[k];
 if([24,30,60,90,120,144].includes(saved.fps))settings.fps=saved.fps;
 if([1,.85,.67,.5].includes(saved.resolution))settings.resolution=saved.resolution;
}catch{}
const spectraNames=['Янтарный','Ледяной голубой','Багровый','Жемчужно-белый'];
const diskColors=new Map();
try{
  for(const [key,value] of JSON.parse(localStorage.getItem('orbit2.diskColors')||'[]'))
    if(typeof key==='string' && Number.isInteger(value) && value>=0 && value<4)diskColors.set(key,value);
}catch{}
const colorKeys=new WeakMap();
function colorKey(disk){
  let key=colorKeys.get(disk);
  if(!key){
    key=disk.serial?'v'+disk.serial+'-'+disk.capacity:'d'+pathSeed(204,catalogKey(disk));
    colorKeys.set(disk,key);
  }
  return key;
}
function diskColor(disk){
  const key=colorKey(disk);
  if(!diskColors.has(key)){
    const list=atlas.systems.includes(disk)?atlas.systems:[...library.values()].filter(n=>!n.waiting);
    let id=max(0,list.indexOf(disk))%4;
    const used=new Set(list.map(n=>diskColors.get(colorKey(n))));
    for(let i=0;i<4&&used.has(id);i++)id=(id+1)%4;
    diskColors.set(key,id);
  }
  return diskColors.get(key);
}
function colorControls(disks){
  if(!disks.length)return '';
  return ("<section class=\"palette\"><h3>" + tr("Свечение чёрных дыр") + "</h3>")+
    disks.map((disk,i)=>{
      const chosen=diskColor(disk);
      return '<fieldset><legend>'+esc(disk.name)+'</legend><div>'+
        spectraNames.map(tr).map((name,j)=>'<label title="'+name+'"><input type="radio" name="hue'+i+'" value="'+j+'" aria-label="'+name+'" '+(chosen===j?'checked':'')+'><i></i></label>').join('')+
        '<output>'+tr(spectraNames[chosen])+'</output></div></fieldset>';
    }).join('')+'</section>';
}
function preferences(){
 const disks=[...new Set([root,...atlas.systems,...library.values()])].filter(n=>!n.waiting&&!n.detached&&n.native===root.native).slice(0,26);
 const select=(k,options)=>'<select id="pref-'+k+'">'+options.map(([value,name])=>'<option value="'+value+'" '+((k==='language'?language:settings[k])===value?'selected':'')+'>'+name+'</option>').join('')+'</select>';
 const row=(name,html)=>'<label class="detail"><span>'+name+'</span>'+html+'</label>';
 const box=(k,name)=>row(name,'<input type="checkbox" id="pref-'+k+'" '+(settings[k]?'checked':'')+'>');
 const status=render?.native?(render.presented?(tr("ORBIT · OpenGL (Rust) · кадров") + " ")+num(render.frames):tr("Запуск OpenGL (Rust)…")):ready?'WebGL 2':tr("Без 3D");
 const reason=typeof nativeRenderer==='function'&&nativeRenderer.failure;
 dialog(tr("Настройки"),("<p>" + tr("Графика ·") + " ")+status+'</p>'+(reason?("<p>" + tr("Сбой OpenGL ·") + " ")+esc(reason)+'</p>':'')+row(tr("Вид систем"),select('spiral',[[false,tr("Чёрные дыры")],[true,tr("Спиральные галактики")]]))+
 row(language==="en"?"Language":"Язык / Language",select("language",[["ru","Русский"],["en","English"]]))+
 colorControls(disks)+row(tr("Звёздный фон"),select('brightSky',[[false,tr("Глубокий космос")],[true,tr("Млечный Путь")]]))+
 box('attractor',tr("Великий аттрактор"))+
 row(tr("Предел кадров в секунду"),select('fps',[24,30,60,90,120,144].map(x=>[x,x])))+
 row(tr("Разрешение сцены"),select('resolution',[1,.85,.67,.5].map(x=>[x,Math.round(100*x)+'%'])))+
 ("<p>" + tr("Когда окно свёрнуто, отрисовка остановлена. В неактивном окне до 24 кадров/с. Пробел ставит движение на паузу.") + "</p>")+
 (typeof hostRequest==='function'?box('autoUSB',tr("Сканировать съёмные диски"))+box('slow',tr("Щадящее сканирование"))+box('watch',tr("Следить за изменениями"))+box('cache',tr("Кэшировать карты на этом ПК"))+
 ("<p>" + tr("Параметры дисков применяются при следующем сканировании. Кэш содержит имена файлов и даты.") + "</p><button class=\"pill\" id=\"clearMaps\">" + tr("Очистить кэш карт") + "</button>"):'')+
 '<p class="credit">ORBIT 2.0.6 · '+tr('Автор')+' <b>LXRD</b></p>' +
 ("<button class=\"primary\" id=\"applySettings\">" + tr("Применить") + "</button>"));
 const palette=dlg.querySelector('.palette');
 if(palette){
   const style=$('pref-spiral');
   style.onchange=()=>palette.hidden=style.value==='true';
   style.onchange();
   palette.onchange=e=>e.target.closest('fieldset').querySelector('output').textContent=tr(spectraNames[e.target.value]);
 }
 if($('clearMaps'))$('clearMaps').onclick=()=>hostRequest('purge',0);
 $('applySettings').onclick=()=>{
  for(const key of Object.keys(settings)){
   const el=$('pref-'+key);if(!el)continue;
   settings[key]=el.type==='checkbox'?el.checked:typeof settings[key]==='boolean'?el.value==='true':Number(el.value);
  }
  disks.forEach((disk,i)=>diskColors.set(colorKey(disk),Number(dlg.querySelector('input[name=hue'+i+']:checked').value)));
  try{localStorage.setItem('orbit2.diskColors',JSON.stringify([...diskColors]))}
  catch{toast(tr("Цвета применены только для этого сеанса."))}
  try{localStorage.setItem('orbit2.settings',JSON.stringify(settings))}catch{}
  const chosen=$('pref-language').value;
  frame.key=null;close();
  changeLanguage(chosen);
 };
}
