import { analyzeSpectrum } from '../analysis/spectrum.ts';
import type { SpectrumInput } from '../analysis/spectrum.ts';

type InputResult = { ok: true; input: SpectrumInput } | { ok: false; diagnostics: string[] };
export type SpectrumSource = {
  key: string;
  dirty: boolean;
  dirtyMessage?: string;
  repeats: string[];
  proposal: boolean;
  input: (repeatId: string | undefined, level: 'schedule' | 'pattern') => InputResult;
};
const SI: [number, string][] = [[1e9, 'G'], [1e6, 'M'], [1e3, 'k'], [1, '']];
const fmt = (value: number) => Number(value.toPrecision(7)).toString();

export function mountSpectrumPanel(read: () => SpectrumSource) {
  const $ = (id: string) => document.getElementById(id) as any;
  if (!$('spectrum-panel')) return { refresh() {} };
  for (const [id, value] of Object.entries({ 'spectrum-basis': 'schedule', 'spectrum-method': 'auto', 'spectrum-rows': '10' })) $(id).value ||= value;
  let sourceKey = '', settingsKey = '', result: any;
  const status = (text: string, error = false) => { $('spectrum-status').textContent = text; $('spectrum-status').className = 'notice ' + (error ? 'error' : ''); };
  function invalidate(text: string) {
    result = undefined;
    $('spectrum-results').hidden = true;
    for (const id of ['spectrum-summary','spectrum-basis-info','spectrum-warnings']) $(id).textContent='';
    $('spectrum-plot').replaceChildren(); $('spectrum-table').replaceChildren();
    $('spectrum-csv').disabled = true;
    status(text);
  }
  function settings() {
    return ['spectrum-repeat', 'spectrum-basis', 'spectrum-count', 'spectrum-method'].map(id => $(id).value).join('|');
  }
  function refresh() {
    const state = read();
    const key = `${state.key}|${state.dirty}`;
    if (key !== sourceKey) {
      sourceKey = key;
      const strip = $('wave-measurements');
      strip.replaceChildren(); strip.hidden = true;
      if (!state.dirty) {
        const basis = state.input(undefined,'schedule');
        if (basis.ok) {
          const stats = analyzeSpectrum(basis.input,{harmonicCount:1,method:'pwl'});
          if (stats.ok) {
            strip.title = stats.basisLabel;
            for (const [label,value] of Object.entries({'DC mean':stats.dc,'Total RMS':stats.totalRms,'Ripple RMS':stats.acRms,'Peak-to-peak':stats.peakToPeak})) {
              const cell=document.createElement('span'), reading=document.createElement('strong');
              cell.textContent=label; reading.textContent=Number(value.toPrecision(5))+' '+stats.unit;
              cell.appendChild(reading); strip.appendChild(cell);
            }
            strip.hidden=false;
          }
        }
      }
      const select = $('spectrum-repeat'), previous = select.value;
      select.replaceChildren();
      for (const id of ['', ...state.repeats]) {
        const option = document.createElement('option'); option.value = id; option.textContent = id || 'Automatic / complete record'; select.appendChild(option);
      }
      select.value = state.repeats.includes(previous) ? previous : '';
      invalidate(state.dirty ? state.dirtyMessage || 'Source draft pending. Apply or restore the source before analysis.' : 'Source changed. Select Analyze / update for the committed source.');
    }
    if (settingsKey !== settings()) { settingsKey = settings(); invalidate('Analysis settings changed. Select Analyze / update.'); }
    $('spectrum-analyze').disabled = state.dirty;
    if (state.dirty) status(state.dirtyMessage || 'Source draft pending. Apply or restore the source before analysis.', true);
    else if (result) status(state.proposal ? 'Results use the committed source. The semantic edit preview is not applied.' : '');
  }
  function svgNode(svg: any, tag: string, attrs: Record<string, any>, text?: string) {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
    if (text !== undefined) node.textContent = text;
    svg.appendChild(node); return node;
  }
  // Positions in the list of analyzed harmonics, starting at 1. Selected high orders are not consecutive.
  const orders=[1,2];
  let active=0;
  function spectrumPlot() {
    const svg=$('spectrum-plot'), box=$('fft-delta');
    svg.replaceChildren(); box.replaceChildren();
    svg.setAttribute('viewBox','0 0 760 230');
    const bins=result.bins.filter((bin:any)=>bin.index>0);
    if (!bins.length) return;
    const ceiling=result.wideBandMaxHz??result.analyzedMaxHz;
    const max=Math.max(...bins.map((bin:any)=>bin.peak),1e-30);
    const logX=$('fft-log-x').checked, logY=$('fft-log-y').checked;
    const low=Math.log10(bins[0].frequencyHz), span=Math.log10(ceiling)-low||1;
    const floor=Math.ceil(Math.log10(max))-8;
    const x=(hz:number)=>70+665*(logX?(Math.log10(hz)-low)/span:hz/ceiling);
    const y=(amp:number)=>185-155*(logY?Math.max(0,(Math.log10(amp)-floor)/8):amp/max);
    const divisor=ceiling>=1e6?1e6:ceiling>=1e3?1e3:1;
    const hzUnit=divisor===1e6?'MHz':divisor===1e3?'kHz':'Hz';
    const short=(n:number)=>Number(n.toPrecision(4)).toString();
    const level=(n:number)=>n!==0&&Math.abs(n)<1e-3?Number(n.toPrecision(4)).toExponential():short(n);
    // Several decades do not fit one unit, so each frequency then has its own prefix.
    const decades=logX&&span>4;
    const hzLabel=(hz:number)=>{
      const [size,prefix]=SI.find(([size])=>hz>=size*(1-1e-9))??[1,''];
      return short(hz/size)+(prefix?' '+prefix:'');
    };
    const ticks:number[]=[];
    if(decades)for(let d=Math.ceil(low-1e-9);d<=low+span+1e-9;d++)ticks.push(10**d);
    else for(let i=0;i<=4;i++)ticks.push(logX?10**(low+span*i/4):ceiling*i/4);
    for(let i=0;i<=4;i++){
      const amp=logY?10**(floor+2*i):max*i/4;
      svgNode(svg,'line',{x1:70,x2:735,y1:y(amp),y2:y(amp),stroke:'#34485f'});
      svgNode(svg,'text',{x:54,y:y(amp)+4,'text-anchor':'end','font-size':11},level(amp));
    }
    for(const hz of ticks)svgNode(svg,'text',{x:x(hz),y:205,'text-anchor':'middle','font-size':11},decades?hzLabel(hz):short(hz/divisor));
    const points=bins.map((bin:any)=>x(bin.frequencyHz)+','+y(bin.peak));
    svgNode(svg,'polyline',{points:points.join(' '),fill:'none',stroke:'#35dfed','stroke-width':2});
    svgNode(svg,'text',{x:70,y:15,'font-size':12},'Peak amplitude ('+result.unit+') · DC excluded');
    svgNode(svg,'text',{x:400,y:227,'text-anchor':'middle','font-size':12},'Frequency ('+(decades?'Hz':hzUnit)+')');
    const peak=result.strongestAC;
    if(peak){
      svgNode(svg,'circle',{cx:x(peak.frequencyHz),cy:y(peak.peak),r:4,fill:'#ffcb65'});
      svgNode(svg,'text',{x:Math.min(x(peak.frequencyHz)+14,545),y:Math.max(64,y(peak.peak)-7),'font-size':12},'H'+peak.index+' · '+(decades?hzLabel(peak.frequencyHz)+(peak.frequencyHz<1e3?' ':'')+'Hz':short(peak.frequencyHz/divisor)+' '+hzUnit)+' · '+level(peak.peak)+' '+result.unit);
    }
    const [a,b]=orders.map((order,i)=>{
      orders[i]=Math.min(order,bins.length);
      const bin=bins[orders[i]-1], px=x(bin.frequencyHz), name=i?'B':'A', color=i?'#cca1ff':'#ffc04d';
      const top=i&&Math.abs(px-x(bins[orders[0]-1].frequencyHz))<26?50:26;
      const g=svgNode(svg,'g',{'data-fft-cursor':name,cursor:'ew-resize',tabindex:0,role:'slider','aria-label':'Cursor '+name+' harmonic','aria-valuemin':1,'aria-valuemax':bins.length,'aria-valuenow':orders[i]});
      svgNode(g,'line',{x1:px,x2:px,y1:26,y2:185,stroke:color,'stroke-dasharray':'4 3'});
      svgNode(g,'circle',{cx:px,cy:y(bin.peak),r:5,fill:color});
      svgNode(g,'rect',{x:px-12,y:top,width:24,height:18,rx:4,fill:color});
      svgNode(g,'text',{x:px,y:top+14,'text-anchor':'middle',style:'fill:#0b182d;font-weight:700'},name);
      svgNode(g,'rect',{x:px-12,y:top,width:24,height:18,fill:'transparent','pointer-events':'all'});
      g.onkeydown=(event:KeyboardEvent)=>{
        if(!['ArrowLeft','ArrowRight'].includes(event.key))return;
        event.preventDefault(); active=i;
        orders[i]=Math.max(1,Math.min(bins.length,orders[i]+(event.key==='ArrowLeft'?-1:1)));
        spectrumPlot(); svg.querySelectorAll('[data-fft-cursor]')[i].focus();
      };
      return bin;
    });
    for(const label of ['H'+a.index,'H'+b.index,'Δf '+fmt(b.frequencyHz-a.frequencyHz)+' Hz','Δpeak '+fmt(b.peak-a.peak)+' '+result.unit]){
      const cell=document.createElement('span'); cell.textContent=label; box.appendChild(cell);
    }
    function place(event:PointerEvent){
      const matrix=svg.getScreenCTM(); if(!matrix)return;
      const px=new DOMPoint(event.clientX,event.clientY).matrixTransform(matrix.inverse()).x;
      const bin=bins.reduce((best:any,next:any)=>Math.abs(x(next.frequencyHz)-px)<Math.abs(x(best.frequencyHz)-px)?next:best);
      if(orders[active]!==bins.indexOf(bin)+1){orders[active]=bins.indexOf(bin)+1;spectrumPlot();}
    }
    svg.onpointerdown=(event:PointerEvent)=>{
      if(!event.isPrimary||event.button!==0)return;
      const handle=(event.target as Element).closest('[data-fft-cursor]');
      if(handle)active=Number(handle.getAttribute('data-fft-cursor')==='B');
      svg.setPointerCapture(event.pointerId); if(!handle)place(event);
    };
    svg.onpointermove=(event:PointerEvent)=>{if(svg.hasPointerCapture(event.pointerId))place(event);};
  }
  for(const id of ['fft-log-x','fft-log-y']) $(id).onchange=()=>{if(result)spectrumPlot();};
  function table() {
    const body = $('spectrum-table'); body.replaceChildren();
    if (!result) return;
    const bins = result.bins.filter((bin: any) => bin.index > 0).slice().sort((a: any, b: any) => b.peak - a.peak || a.index - b.index).slice(0, Number($('spectrum-rows').value));
    for (const bin of bins) {
      const row = document.createElement('tr');
      for (const value of [String(bin.index), fmt(bin.frequencyHz), fmt(bin.peak), fmt(bin.rms)]) {
        const cell = document.createElement('td'); cell.textContent = value; row.appendChild(cell);
      }
      body.appendChild(row);
    }
    $('spectrum-peak-heading').textContent = `Peak (${result.unit})`;
    $('spectrum-rms-heading').textContent = `RMS (${result.unit})`;
    $('spectrum-table-caption').textContent = `${bins.length} strongest analyzed AC components · signed DC ${fmt(result.dc)} ${result.unit} is separate`;
  }
  function render() {
    const r = result, unit = r.unit, strong = r.strongestAC;
    $('spectrum-results').hidden = false;
    $('spectrum-summary').textContent = `DC average: ${fmt(r.dc)} ${unit} · Total RMS: ${fmt(r.totalRms)} ${unit} · AC / ripple RMS: ${fmt(r.acRms)} ${unit} · Input peak-to-peak: ${fmt(r.peakToPeak)} ${unit}.`;
    $('spectrum-basis-info').textContent = `${r.basisLabel} · ${fmt(r.durationS)} s · ${r.method === 'fft' ? 'FFT numerical estimate' : 'PWL Fourier coefficients'} · Bin spacing ${fmt(1 / r.durationS)} Hz · Highest analyzed frequency ${fmt(r.analyzedMaxHz)} Hz.${r.wideBandMaxHz ? ` Selected harmonics up to ${fmt(r.wideBandMaxHz)} Hz.` : ''} ${r.method === 'fft' ? `${r.sampleCount} samples · Sample rate ${fmt(r.sampleCount / r.durationS)} Hz · Nyquist ${fmt(r.sampleCount / (2 * r.durationS))} Hz.` : ''} ${strong ? `Strongest analyzed AC component: order ${strong.index}, ${fmt(strong.frequencyHz)} Hz, ${fmt(strong.peak)} ${unit} peak, ${fmt(strong.rms)} ${unit} RMS.` : 'No nonzero AC component in the analyzed band.'}`;
    $('spectrum-warnings').textContent = [...r.warnings, `Unresolved input AC RMS above the analyzed band: ${fmt(r.unresolvedAcRms)} ${unit}. The analysis ceiling is not the highest harmonic present.`].join('\n');
    $('spectrum-warnings').className = 'notice';
    spectrumPlot(); table(); $('spectrum-csv').disabled = false;
    status(read().proposal ? 'Results use the committed source. The semantic edit preview is not applied.' : '');
  }
  for (const id of ['spectrum-repeat', 'spectrum-basis', 'spectrum-method']) $(id).onchange = refresh;
  $('spectrum-count').oninput = refresh;
  $('spectrum-rows').onchange = table;
  $('spectrum-analyze').onclick = () => {
    refresh(); const state = read(); if (state.dirty) return;
    try {
      const count = Number($('spectrum-count').value);
      if (!Number.isInteger(count) || count < 1 || count > 2048) throw Error('Enter an integer harmonic count from 1 to 2048.');
      const adapted = state.input($('spectrum-repeat').value || undefined, $('spectrum-basis').value);
      if (!adapted.ok) throw Error(adapted.diagnostics.join('\n'));
      const analyzed = analyzeSpectrum(adapted.input, { harmonicCount: count, method: $('spectrum-method').value, wideBand: true });
      if (!analyzed.ok) throw Error(analyzed.diagnostics.join('\n'));
      result = analyzed; render();
    } catch (error) { invalidate((error as Error).message); status((error as Error).message, true); }
  };
  $('spectrum-csv').onclick = () => {
    refresh(); if (!result) return;
    const unit = result.unit;
    const header = `# Spectrum analysis only; ${result.basisLabel.replace(/[\r\n]/g, ' ')}; ${result.method}\n# Signed DC ${result.dc} ${unit}; duration ${result.durationS} s; finite analyzed band ${result.analyzedMaxHz} Hz${result.wideBandMaxHz ? `; selected harmonics up to ${result.wideBandMaxHz} Hz` : ''}\norder,frequency_Hz,peak_${unit},rms_${unit},phase_rad\n`;
    const csv = header + result.bins.map((bin: any) => {
      return [bin.index, bin.frequencyHz, bin.peak, bin.rms, bin.phaseRad].join(',');
    }).join('\n') + '\n';
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' })), link = document.createElement('a');
    link.href = url; link.download = 'wavecraft-spectrum.csv'; link.click(); setTimeout(() => URL.revokeObjectURL(url), 2000);
  };
  refresh();
  if (!read().dirty) $('spectrum-analyze').onclick();
  return { refresh };
}
