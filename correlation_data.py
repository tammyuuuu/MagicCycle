"""Embed current research data and shared UI modules for local and static pages."""
import json
import copy
import hashlib
from pathlib import Path

ROOT = Path(__file__).resolve().parent


def _script_json(value):
    return json.dumps(value, ensure_ascii=False, allow_nan=False, separators=(",", ":")).replace("<", "\\u003c")


def investment_script(access_snapshot=None):
    """Embed only public versioned data; account data stays in the browser."""
    manifest = json.loads((ROOT / 'workspace_data' / 'manifest.json').read_text(encoding='utf-8'))
    name = manifest['current']
    if Path(name).name != name or not name.endswith('.json'):
        raise ValueError('Invalid workspace data manifest')
    payload = json.loads((ROOT / 'workspace_data' / name).read_text(encoding='utf-8'))
    payload['fund_names'] = json.loads((ROOT/'workspace_data/public_fund_names.json').read_text(encoding='utf8'))['names']
    encoded = _script_json(payload)
    if access_snapshot is None:
        path=ROOT/'docs/purchase_monitor.json'
        try:access_snapshot=json.loads(path.read_text(encoding='utf8')) if path.exists() else None
        except (ValueError,OSError):access_snapshot=None
    monitor=_script_json(access_snapshot)
    quote_path=ROOT/'docs/account_nav.json'
    quote_snapshot=json.loads(quote_path.read_text(encoding='utf8')) if quote_path.exists() else None
    account_quotes=_script_json(quote_snapshot)
    product_assets=_script_json(json.loads((ROOT/'product_assets.json').read_text(encoding='utf8')))
    calendar=_script_json(json.loads((ROOT/'ashare_calendar.json').read_text(encoding='utf8')))
    scripts = ['window.ASHARE_CALENDAR='+calendar+';','window.PRODUCT_ASSETS='+product_assets+';','window.WORKSPACE_DATA=' + encoded + ';','window.FUND_ACCESS_MONITOR='+monitor+';','window.ACCOUNT_NAV_SNAPSHOT='+account_quotes+';']
    scripts.extend((ROOT / name).read_text(encoding='utf-8') for name in
                   ['strategy_labels.js','dynamic_allocation.js','personal_signals.js','purchase_monitor.js','strategy_lab.js','personal_ledger.js','monitor_positions.js','ledger_chart.js','ledger_ui.js','ledger_ocr.js'])
    return chr(10).join(scripts)


def static_investment_scripts(access_snapshot, output_dir):
    """Content-addressed static bundles; original inline Flask entry stays compatible."""
    output=Path(output_dir)/'assets'
    output.mkdir(parents=True,exist_ok=True)
    manifest=json.loads((ROOT/'workspace_data/manifest.json').read_text(encoding='utf8'))
    payload=json.loads((ROOT/'workspace_data'/manifest['current']).read_text(encoding='utf8'))
    account=copy.deepcopy(payload)
    # The mobile page only offers trailing1/3/5 years. Export one continuously
    # running actual-fund account per strategy, not every legacy segment/mode.
    # Original archived research runs stay in workspace_data unchanged.
    runs={}
    for strategy in account['research']['strategies']:
        archived=strategy.pop('runs',[])
        continuous=strategy.pop('continuous_run',None)
        if continuous is None:
            continuous=next((r for r in archived if r['segment']=='real_2020' and r['mode']=='rebalance'),None)
        runs[strategy['id']]={'runs':[],'continuous_run':continuous}
    light={**account,'calendar':[],'funds':{c:{**f,'nav':f['nav'][-1:]} for c,f in account['funds'].items()}}
    quotes=json.loads((ROOT/'docs/account_nav.json').read_text(encoding='utf8'))
    products=json.loads((ROOT/'product_assets.json').read_text(encoding='utf8'))
    def bundle(label,text):
        data=text.encode('utf8');name=f'{label}.{hashlib.sha256(data).hexdigest()[:16]}.js'
        (output/name).write_bytes(data)
        return './assets/'+name
    calendar=json.loads((ROOT/'ashare_calendar.json').read_text(encoding='utf8'))
    core='\n'.join(['window.ASHARE_CALENDAR='+_script_json(calendar)+';','window.PRODUCT_ASSETS='+_script_json(products)+';',
        'window.WORKSPACE_DATA='+_script_json(light)+';',
        'window.FUND_ACCESS_MONITOR='+_script_json(access_snapshot)+';']+
        [(ROOT/f).read_text(encoding='utf8') for f in ['strategy_labels.js','dynamic_allocation.js','personal_signals.js','purchase_monitor.js','personal_ledger.js','monitor_positions.js']])
    names=json.loads((ROOT/'workspace_data/public_fund_names.json').read_text(encoding='utf8'))['names']
    names_url=bundle('fund-names','window.WORKSPACE_DATA.fund_names='+_script_json(names)+';')
    data=bundle('account-data','window.WORKSPACE_DATA.funds='+_script_json(account['funds'])+';\nwindow.ACCOUNT_NAV_SNAPSHOT='+_script_json(quotes)+';')
    runtime=bundle('workspace','\n'.join((ROOT/f).read_text(encoding='utf8') for f in ['ledger_ui.js','ledger_ocr.js']))
    chart=bundle('ledger-chart',(ROOT/'ledger_chart.js').read_text(encoding='utf8'))
    worker=bundle('ledger-worker','\n'.join((ROOT/f).read_text(encoding='utf8') for f in ['personal_ledger.js','ledger_worker.js']))
    research=bundle('research','(()=>{const runs='+_script_json(runs)+';window.XINGXUN_RESEARCH_RUNS=runs;for(const s of window.WORKSPACE_DATA.research.strategies)Object.assign(s,runs[s.id]||{runs:[]});})();')
    lab=bundle('strategy-lab',(ROOT/'strategy_lab.js').read_text(encoding='utf8'))
    core_url=bundle('today',core)
    loader=bundle('loader','window.XINGXUN_ASSETS='+_script_json(dict(data=data,names=names_url,runtime=runtime,chart=chart,worker=worker,research=research,lab=lab))+';\n'+(ROOT/'static_loader.js').read_text(encoding='utf8'))
    urls=[core_url,loader,runtime,worker,chart,data,names_url,research,lab]
    return ''.join(f'<script src="{url}" defer></script>' for url in [core_url,loader]),urls
