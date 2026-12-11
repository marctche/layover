/* Setup cartography: existing catalog + local vectors; no route before planning. */
(function(g){
'use strict';
var M=g.LayoverMapD3, NS='http://www.w3.org/2000/svg',seq=0;
var topo=g.LayoverWorld, obj=topo.objects.countries;
var features=topojson.feature(topo,obj).features.filter(function(f){return +f.id!==10;});
var landCollection={type:'FeatureCollection',features:features};
/* Boundary meshes are built once from the bundled topology: coast (a===b) and shared borders (a!==b, drawn once). */
var notAntarctica=function(a,b){return +a.id!==10&&+b.id!==10;};
var coastMesh=topojson.mesh(topo,obj,function(a,b){return a===b&&notAntarctica(a,b);});
var borderMesh=topojson.mesh(topo,obj,function(a,b){return a!==b&&notAntarctica(a,b);});
var outlineCache={};
/* Outline of the picked countries (their coast plus every border they touch), cached per selection. */
function outlineFor(ids){
  var key=ids.slice().sort().join(',');if(!key)return null;
  if(!outlineCache[key]){var set={};ids.forEach(function(i){set[+i]=1;});outlineCache[key]=topojson.mesh(topo,obj,function(a,b){return notAntarctica(a,b)&&(a===b?set[+a.id]:(set[+a.id]||set[+b.id]));});}
  return outlineCache[key];
}
/* Main landmass of a country: drop far-off islands and territories so framing follows where the trip actually is. */
var mainCache={};
function mainPart(f){
  if(mainCache[f.id])return mainCache[f.id];
  var geom=f.geometry,out=f;
  if(geom.type==='MultiPolygon'){
    var parts=geom.coordinates.map(function(c){var p={type:'Polygon',coordinates:c};return {c:c,a:d3.geoArea(p)};});
    var big=parts.reduce(function(m,p){return p.a>m.a?p:m;},parts[0]),bc=d3.geoCentroid({type:'Polygon',coordinates:big.c});
    var keep=parts.filter(function(p){return p===big||d3.geoDistance(bc,d3.geoCentroid({type:'Polygon',coordinates:p.c}))<.38;}).map(function(p){return p.c;});
    out={type:'Feature',id:f.id,geometry:{type:'MultiPolygon',coordinates:keep}};
  }
  return mainCache[f.id]=out;
}
var reduced=function(){return matchMedia('(prefers-reduced-motion: reduce)').matches;};
var originalFlag=M.flag;
M.flag=function(code,opts){
  var raw=originalFlag(code,opts), id='setup-stamp-'+(++seq), holes='';
  for(var x=0;x<=640;x+=64) holes+='<circle cx="'+x+'" cy="0" r="16" fill="black"/><circle cx="'+x+'" cy="480" r="16" fill="black"/>';
  for(var y=64;y<480;y+=64) holes+='<circle cx="0" cy="'+y+'" r="16" fill="black"/><circle cx="640" cy="'+y+'" r="16" fill="black"/>';
  return raw.replace(/(<svg[^>]*>)/,'$1<defs><mask id="'+id+'"><rect width="640" height="480" fill="white"/>'+holes+'</mask></defs><g mask="url(#'+id+')">').replace(/<\/svg>$/,'</g></svg>');
};
/* Widen a degree box so tiny countries and city pairs are not over-zoomed (110m data cannot show them anyway). */
function minSpan(fc,lng,lat){
  var b=d3.geoBounds(fc),w=b[1][0]-b[0][0];if(w<0)w+=360;var h=b[1][1]-b[0][1];
  if(w>=lng&&h>=lat)return fc;
  var cx=b[0][0]+w/2,cy=(b[0][1]+b[1][1])/2,hw=Math.max(w,lng)/2,hh=Math.max(h,lat)/2;
  return {type:'FeatureCollection',features:fc.features.concat([{type:'Feature',properties:{},geometry:{type:'MultiPoint',coordinates:[[cx-hw,Math.max(-80,cy-hh)],[cx+hw,Math.min(80,cy+hh)]]}}])};
}
M.create=function(host,opts){
  opts=opts||{};var countries=[],cities=[],from={},positions={},previous={},frame=0,uid=++seq,outline=null;
  host.classList.add('setup-map');
  function el(tag,attrs,parent){var n=document.createElementNS(NS,tag);Object.keys(attrs||{}).forEach(function(k){n.setAttribute(k,attrs[k]);});if(parent)parent.appendChild(n);return n;}
  function schedule(){cancelAnimationFrame(frame);frame=requestAnimationFrame(draw);}
  /* Greedy label placement: marker centers stay put, labels move to the first free slot. */
  function placeLabels(items,w,h){
    var placed=[],pins=items.map(function(it){return {x0:it.pt[0]-9,x1:it.pt[0]+9,y0:it.pt[1]-9,y1:it.pt[1]+9};});
    function hit(a,b){return a.x0<b.x1&&a.x1>b.x0&&a.y0<b.y1&&a.y1>b.y0;}
    items.forEach(function(it,i){
      var tw=it.name.length*(h<300?6.4:7)+6,lh=it.ev?30:16,x=it.pt[0],y=it.pt[1],gap=14;
      var C=[['start',x+gap,y-8],['end',x-gap-tw,y-8],['middle',x-tw/2,y-10-lh],['middle',x-tw/2,y+10],['start',x+gap,y-12-lh],['start',x+gap,y+12],['end',x-gap-tw,y-12-lh],['end',x-gap-tw,y+12]];
      var best=null,bestScore=1e9;
      C.forEach(function(c,k){
        var box={x0:c[1],y0:c[2],x1:c[1]+tw,y1:c[2]+lh},score=k*.01;
        if(box.x0<4||box.x1>w-4||box.y0<4||box.y1>h-4)score+=100;
        placed.forEach(function(p){if(hit(box,p))score+=10;});
        pins.forEach(function(p,j){if(j!==i&&hit(box,p))score+=5;});
        if(score<bestScore){bestScore=score;best={anchor:c[0],box:box,k:k};}
      });
      placed.push(best.box);it.label=best;
    });
  }
  function draw(){
    var w=host.clientWidth||680,h=host.clientHeight||460;
    var selIds=countries.map(function(c){return +M.COUNTRIES[c].num;});
    var selected=features.filter(function(f){return selIds.indexOf(+f.id)>=0;});
    var points=cities.map(function(c){var p=M.CITY_DB[c.name];return p?[p.lng,p.lat]:null;}).filter(Boolean);
    var proj,small=h<300,padX=small?24:48,padY=small?20:44;
    if(selected.length||points.length){
      var parts=selected.map(mainPart).concat(points.length?[{type:'Feature',properties:{},geometry:{type:'MultiPoint',coordinates:points}}]:[]);
      proj=d3.geoMercator().fitExtent([[padX,padY],[w-padX,h-padY]],minSpan({type:'FeatureCollection',features:parts},small?24:18,small?14:11));
    }else proj=d3.geoNaturalEarth1().fitExtent([[10,8],[w-10,h-8]],landCollection);
    proj.clipExtent([[0,0],[w,h]]);
    var path=d3.geoPath(proj),svg=el('svg',{viewBox:'0 0 '+w+' '+h,width:w,height:h,'aria-label':opts.label||'Your selected places',role:'group'});
    var defs=el('defs',{},svg);
    var pitch=small?5:5.5;
    [['land','#d9d9d1',.9],['picked','#b4b5a9',1.1]].forEach(function(p){var pat=el('pattern',{id:p[0]+uid,width:pitch,height:pitch,patternUnits:'userSpaceOnUse'},defs);el('circle',{cx:pitch/2,cy:pitch/2,r:p[2],fill:p[1]},pat);});
    var dLand=[],dPicked=[];
    features.forEach(function(f){var d=path(f);if(!d)return;(selected.indexOf(f)>=0?dPicked:dLand).push(d);});
    el('path',{d:dLand.join(''),fill:'url(#land'+uid+')'},svg);
    el('path',{d:dPicked.join(''),fill:'url(#picked'+uid+')'},svg);
    var line={fill:'none','pointer-events':'none','vector-effect':'non-scaling-stroke','stroke-linejoin':'round','stroke-linecap':'round'};
    el('path',Object.assign({d:path(borderMesh)||'',stroke:'#e1e1da','stroke-width':.5},line),svg);
    el('path',Object.assign({d:path(coastMesh)||'',stroke:'#d6d6ce','stroke-width':.6},line),svg);
    if(outline)el('path',Object.assign({d:path(outline)||'',stroke:'#c3c4b9','stroke-width':.7},line),svg);
    var next={};positions={};
    var items=[];
    cities.forEach(function(c){var geo=M.CITY_DB[c.name];if(!geo)return;var pt=proj([geo.lng,geo.lat]);positions[c.name]=pt;items.push({c:c,pt:pt,name:c.name,ev:!!(c.events&&opts.editable&&h>=300)});});
    if(opts.editable)placeLabels(items,w,h);
    items.forEach(function(it,i){
      var c=it.c,pt=it.pt;
      var marker=el('g',{transform:'translate('+pt[0]+','+pt[1]+')'},svg);
      var body=el('g',{'class':'setup-pin',tabindex:opts.editable?'0':'-1',role:opts.editable?'button':'img','aria-label':c.name+(c.must?', must visit':'')+(c.events?', '+c.events+' fixed events':'' )},marker);
      var L=it.label;
      if(L&&L.k>=4){ /* diagonal slot: a short neutral leader shows which point the label belongs to */
        var nx=Math.max(L.box.x0,Math.min(pt[0],L.box.x1))-pt[0],ny=Math.max(L.box.y0,Math.min(pt[1],L.box.y1))-pt[1];
        el('line',{x1:0,y1:0,x2:nx,y2:ny,stroke:'#77786d','stroke-width':.8,'pointer-events':'none'},body);
      }
      el('circle',{r:c.must?8:5,fill:'var(--bg)',stroke:'var(--ink)','stroke-width':1.5},body);
      if(c.must)el('circle',{r:3,fill:'var(--ink)'},body);
      if(L){
        var tx=L.anchor==='start'?L.box.x0:L.anchor==='end'?L.box.x1:(L.box.x0+L.box.x1)/2;
        var txt=el('text',{x:tx-pt[0],y:L.box.y0+12-pt[1],'text-anchor':L.anchor,'class':'setup-pin-label'},body);txt.textContent=c.name;
        if(it.ev){var t=el('text',{x:tx-pt[0],y:L.box.y0+27-pt[1],'text-anchor':L.anchor,'class':'setup-event-label'},body);t.textContent=c.events+' fixed '+(c.events===1?'event':'events');}
      }
      el('title',{},body).textContent=c.name;
      if(opts.editable){body.addEventListener('click',function(){opts.onEdit(c.name);});body.addEventListener('keydown',function(e){if(e.key==='Enter'||e.key===' '){e.preventDefault();opts.onEdit(c.name);}});}
      next[c.name]=body;
      if(!previous[c.name]&&!from[c.name]&&!reduced())body.animate([{opacity:0,transform:'translateY(-24px) scale(.6)'},{opacity:1,transform:'translateY(4px) scale(1.15)',offset:.7},{transform:'none'}],{duration:520,delay:i*45,easing:'cubic-bezier(.2,.7,.2,1)'});
    });
    host.replaceChildren(svg);
    Object.keys(from).forEach(function(name){var f=from[name],pt=positions[name],target=next[name];delete from[name];
      var box=host.getBoundingClientRect();
      if(!pt||!target||reduced()||!box.width)return;   /* map closed or reduced motion: no flight */
      var ghost=document.createElement('div');ghost.className='setup-flying-chip';ghost.textContent=name;
      Object.assign(ghost.style,{left:f.left+'px',top:f.top+'px',width:f.width+'px',height:f.height+'px'});document.body.appendChild(ghost);target.style.opacity='0';
      var dx=box.left+pt[0]-f.left-f.width/2,dy=box.top+pt[1]-f.top-f.height/2;
      ghost.animate([{transform:'translate(0,0) scale(1)',opacity:1},{transform:'translate('+dx*.5+'px,'+(dy*.5-50)+'px) scale(.9)',opacity:1,offset:.5},{transform:'translate('+dx+'px,'+dy+'px) scale(.12)',opacity:0}],{duration:620,easing:'cubic-bezier(.3,.7,.2,1)'}).onfinish=function(){ghost.remove();target.style.opacity='1';target.animate([{transform:'scale(.45)'},{transform:'scale(1.28)',offset:.55},{transform:'scale(1)'}],{duration:430,easing:'ease-out'});};
    });
    previous=next;
  }
  var ro=new ResizeObserver(schedule);ro.observe(host);schedule();
  return {setCountries:function(c){countries=c.slice();outline=outlineFor(countries.map(function(k){return M.COUNTRIES[k].num;}));schedule();},setCities:function(c){cities=c.slice();schedule();},expectFrom:function(name,rect){from[name]=rect;},closePopup:function(){},pulse:function(name){var n=previous[name];if(n&&!reduced())n.animate([{transform:'scale(1)'},{transform:'scale(1.2)',offset:.5},{transform:'scale(1)'}],{duration:500});},destroy:function(){ro.disconnect();cancelAnimationFrame(frame);}};
};
g.LayoverMap=M;
})(window);
