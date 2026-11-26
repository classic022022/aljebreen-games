// يجلب صورة رئيسية لكل مقالة ويكيبيديا من ويكيميديا كومنز مع بيانات الرخصة
// يعمل داخل GitHub Actions. التشغيل: node the-floor/tools/fetch-photos.mjs
import fs from 'node:fs'; import path from 'node:path'; import sharp from 'sharp';
const ROOT=path.resolve(path.dirname(new URL(import.meta.url).pathname),'..');
const list=JSON.parse(fs.readFileSync(path.join(ROOT,'tools/photos-list.json'),'utf8'));
const UA='AljebreenGames/1.0 (family quiz game; https://github.com/classic022022/aljebreen-games)';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const get=async u=>{ for(let i=0;i<3;i++){ const r=await fetch(u,{headers:{'User-Agent':UA}}); if(r.ok) return r; await sleep(1500*(i+1)); } throw new Error('HTTP fail '+u); };
const strip=s=>String(s||'').replace(/<[^>]+>/g,'').replace(/\s+/g,' ').trim();
fs.mkdirSync(path.join(ROOT,'img'),{recursive:true}); fs.mkdirSync(path.join(ROOT,'data'),{recursive:true});
const prev=(()=>{try{return JSON.parse(fs.readFileSync(path.join(ROOT,'data/photo-credits.json'),'utf8')).credits||{}}catch(e){return {}}})();
const credits={}, fails=[], cand={};
for(const [id,title,fileOverride] of list){
  try{
    let file=fileOverride;
    if(file&&file.startsWith('search:')){ // مرشحات من بحث كومنز للاختيار اليدوي
      const q=file.slice(7); const j=await (await get('https://commons.wikimedia.org/w/api.php?action=query&format=json&list=search&srnamespace=6&srlimit=12&srsearch='+encodeURIComponent(q+' filetype:bitmap'))).json();
      fs.mkdirSync(path.join(ROOT,'img/cand'),{recursive:true}); let n=0; cand[id]=[];
      for(const hit of j.query.search){ if(n>=4) break; const fname=hit.title.replace(/^File:/,'');
        const k=await (await get('https://commons.wikimedia.org/w/api.php?action=query&format=json&prop=imageinfo&iiprop=url|extmetadata|mime|size&iiurlwidth=900&titles='+encodeURIComponent(hit.title))).json();
        const p=Object.values(k.query.pages)[0]; const ii=p.imageinfo&&p.imageinfo[0]; if(!ii||!/jpeg|png/.test(ii.mime)||ii.width<700) continue; const md=ii.extmetadata||{};
        const r=await get(ii.thumburl||ii.url); const buf=Buffer.from(await r.arrayBuffer()); n++;
        const fn='img/cand/'+id+'_'+n+(ii.mime.includes('png')?'.png':'.jpg'); fs.writeFileSync(path.join(ROOT,fn),buf);
        cand[id].push({file:fname,img:fn,license:strip(md.LicenseShortName&&md.LicenseShortName.value),artist:strip(md.Artist&&md.Artist.value).slice(0,120),page:ii.descriptionurl,bytes:buf.length});
        await sleep(250); }
      if(prev[id]&&prev[id].chosen) credits[id]=prev[id];
      console.log('CAND',id,q,n); continue; }
    if(!file){ const j=await (await get('https://en.wikipedia.org/w/api.php?action=query&format=json&redirects=1&prop=pageimages&piprop=name&titles='+encodeURIComponent(title))).json();
      const pg=Object.values(j.query.pages)[0]; file=pg.pageimage; if(!file) throw new Error('no page image'); }
    const k=await (await get('https://commons.wikimedia.org/w/api.php?action=query&format=json&prop=imageinfo&iiprop=url|extmetadata|mime&iiurlwidth=900&titles='+encodeURIComponent('File:'+file))).json();
    const p=Object.values(k.query.pages)[0]; if(!p.imageinfo) throw new Error('not on Commons (maybe non-free): '+file);
    const ii=p.imageinfo[0], md=ii.extmetadata||{};
    const url=ii.thumburl||ii.url; const r=await get(url);
    // ضغط موحد: JPEG بجودة 80 وأقصى بعد 900 بكسل، بخلفية بيضاء للصور الشفافة
    const raw=Buffer.from(await r.arrayBuffer()); const ext='jpg';
    const buf=await sharp(raw).flatten({background:'#ffffff'}).resize(900,900,{fit:'inside',withoutEnlargement:true}).jpeg({quality:80,progressive:true,mozjpeg:true}).toBuffer();
    for(const e of ['jpg','png','svg','webp']){ const f=path.join(ROOT,'img',id+'.'+e); if(fs.existsSync(f)) fs.unlinkSync(f); }
    fs.writeFileSync(path.join(ROOT,'img',id+'.'+ext),buf); const meta=await sharp(buf).metadata(); ii.thumbwidth=meta.width; ii.thumbheight=meta.height;
    credits[id]={title,file,img:'img/'+id+'.'+ext,w:ii.thumbwidth||ii.width,h:ii.thumbheight||ii.height,bytes:buf.length,
      license:strip(md.LicenseShortName&&md.LicenseShortName.value),artist:strip(md.Artist&&md.Artist.value).slice(0,120),page:ii.descriptionurl};
    console.log('OK',id,title,'→',file,credits[id].license,buf.length);
  }catch(e){ fails.push([id,title,String(e.message||e)]); console.log('FAIL',id,title,e.message); }
  await sleep(300);
}
fs.writeFileSync(path.join(ROOT,'data/photo-credits.json'),JSON.stringify({generated:new Date().toISOString(),credits,fails,cand},null,1));
console.log('done',Object.keys(credits).length,'ok,',fails.length,'failed');
