"""Reproduce only active strategies, from cached inputs. No selection or networking."""
from pathlib import Path
import json,hashlib
import numpy as np,pandas as pd
import config
from broad_individual_strategy import individual_frame,CSI500_VERSION
import shutil
from research_broad_individual import execute
from research_sector_partial_exit import backtest_partial
from us_guidance import guidance_frame,VERSION as US_VERSION
from gold_combination_strategy import ROOT as GOLD_ROOT, replay as replay_gold, backtest_summary,STRATEGY_VERSION as GOLD_VERSION
from industry_strategy import reclaim_frame, RECLAIM_VERSION

ROOT=Path(__file__).resolve().parent;OUT=ROOT/'results/active_strategy_backtests'
def main():
 OUT.mkdir(parents=True,exist_ok=True);assets={};hashes={};report=[]
 archive=OUT/'archive_csi500_v3'
 if (OUT/'summary.json').exists() and not archive.exists():
  archive.mkdir()
  for old in list(OUT.glob('510500_*'))+[OUT/'summary.json',OUT/'summary.csv',OUT/'ACCEPTANCE.md']:
   if old.is_file():shutil.copy2(old,archive/old.name)
 from csi500_trend_strategy import STRATEGY_VERSION as CSI500_TREND
 pinned_csi500=json.loads((ROOT/'monitor_release/research.json').read_text(encoding='utf8'))
 trend_backtests={}
 for row in pinned_csi500['experiments']:
  if row['rule']==CSI500_TREND:
   trend_backtests[row['window']]=dict(start=row['start'],end=row['end'],annual_pct=row['annual'],annual_method='CAGR',
       max_drawdown_pct=-row['drawdown'],total_pct=round(row['pnl']/20,9),orders=row['buys']+row['sells'],
       note='Test T16_2_8 固定规则；2000元预算，510500收盘信号，006087下一交易日净值。峰值本金口径，含空仓期及赎回费。')
 for item in config.TARGET_ETFS:
  if item['code']=='510500':
   # Frozen NAV replay from MagicCycle-Actions-Test, independent of ETF open-price replay.
   assets['510500']=dict(version=CSI500_TREND,backtests=trend_backtests)
   report.append(dict(code='510500',version=CSI500_TREND,**trend_backtests['5']))
   continue
  if item.get('strategy_mode')=='sector_timing':
   code=item['code']
   from sector_timing_strategy import SPECS, backtests
   version=SPECS[code]['selected']
   assets[code]=dict(version=version,backtests=backtests(code))
   report.append(dict(code=code,version=version,**assets[code]['backtests']['5']))
   continue
  code=item['code'];path=ROOT/f'data_cache/etf_{code}_tencent.csv';p=pd.read_csv(path,index_col='date',parse_dates=True).sort_index().loc[:'2026-10-30'];p.attrs['code']=code;hashes[str(path.relative_to(ROOT))]=hashlib.sha256(path.read_bytes()).hexdigest();tests={}
  if code=='518850':
   version=GOLD_VERSION
   tests['default']=backtest_summary()
   date_end=tests['default']['end']
   quotes=pd.read_csv(GOLD_ROOT/'verified_daily.csv',index_col='date',parse_dates=True).close.loc['2007':date_end]
   curve=replay_gold(quotes)
   curve.to_csv(OUT/f'{code}_daily.csv')
   curve.loc[curve.signed_trade.ne(0)].to_csv(OUT/f'{code}_trades.csv')
   for filename in ('verified_daily.csv','schedule.csv'):
    source=GOLD_ROOT/filename
    hashes[str(source.relative_to(ROOT))]=hashlib.sha256(source.read_bytes()).hexdigest()
  elif code=='588000' and item['broad_strategy']=='trend16_buffer2_daily':
   from star50_event_strategy import VERSION, OLD_VERSION, replay
   path=ROOT/'reference_price_inputs/star50_event7_20261127.csv'
   prices=pd.read_csv(path,index_col='date',parse_dates=True)
   hashes[str(path.relative_to(ROOT))]=hashlib.sha256(path.read_bytes()).hexdigest()
   version=VERSION
   for years in (1,3,5):
    tests[str(years)],curve,trades=replay(prices,prices.index[-1]-pd.DateOffset(years=years))
   old_summary=replay(prices,prices.index[-1]-pd.DateOffset(years=5),OLD_VERSION)[0]
   curve.to_csv(OUT/'588000_5_daily.csv');pd.DataFrame(trades).to_csv(OUT/'588000_5_trades.csv',index=False)
  elif code=='588170':
   from industry_strategy import replay, STRATEGY_VERSION as legacy_sector
   version=item.get('industry_profile',{}).get('exit_rule',legacy_sector)
   tests['default'],curve,trades=replay(p,p.index[0],version)
   other_sector=legacy_sector if version==RECLAIM_VERSION else RECLAIM_VERSION
   sector_comparison=replay(p,p.index[0],other_sector)[0]
   curve.to_csv(OUT/'588170_daily.csv');pd.DataFrame(trades).to_csv(OUT/'588170_trades.csv',index=False)
  elif item.get('strategy_mode')=='broad_individual':
   sid=item['broad_strategy'];version='csi300_value_confirm_v2' if code=='510300' else 'star50_buffer_v2'
   if code!='588000':
    pe=ROOT/f'data_cache/valuation_{"000905" if code=="510500" else "000300"}_SH.csv';h=pd.read_csv(pe,parse_dates=['date']);hashes[str(pe.relative_to(ROOT))]=hashlib.sha256(pe.read_bytes()).hexdigest()
   else:h=pd.DataFrame(columns=['date','pe'])
   for year in [3,5,10] if code=='510300' else [5]:
    f=individual_frame(p,h,sid,year);valid=np.flatnonzero(f.ready)
    if not len(valid) or valid[0]+1>=len(p):continue
    start=int(valid[0])+1;stats,curve,trades=execute(p,f.position,start);tests[str(year)]=pack(curve,version,stats['trades'],year)
    curve.to_csv(OUT/f'{code}_{year}_daily.csv');pd.DataFrame(trades).to_csv(OUT/f'{code}_{year}_trades.csv',index=False)
  else:
   if code in ['513500','513100']:
    f=guidance_frame(p.close);target=f.target;entry=f.entry_allowed;version=US_VERSION;start=int(np.flatnonzero(f.ready)[0])+1;limit=.10
   else:
    f=reclaim_frame(p);target=f.target;entry=f.entry_allowed;version=RECLAIM_VERSION;start=20;limit=.20
   stats,curve,trades=backtest_partial(p,target,start,len(p),entry_allowed=entry,limit_pct=limit)
   tests['default']=pack(curve,version,len(trades));curve.to_csv(OUT/f'{code}_daily.csv');pd.DataFrame(trades).to_csv(OUT/f'{code}_trades.csv',index=False)
  assets[code]=dict(version=version,backtests=tests)
  if code=='588170':assets[code]['comparison']={other_sector:sector_comparison}
  if code=='588000' and item['broad_strategy']=='trend16_buffer2_daily':
   assets[code]['comparison']={OLD_VERSION:old_summary}
  bt=tests.get('5') or tests.get('default');report.append(dict(code=code,version=version,**bt))
 # Bond is a separate reinvested NAV buy-and-hold model, not an ETF timing strategy.
 path=ROOT/'research_xingxun_v2/clean_v2/000015.csv';b=pd.read_csv(path,index_col='date',parse_dates=True);v=b.tr/b.tr.iloc[0]/1.0008;curve=pd.DataFrame({'equity':100000*v},index=b.index)
 bt=pack(curve,'bond_hold_v1',1);bt['note']='分红再投资长期持有；申购费0.08%，期末长期赎回费0；历史条件模拟。';assets['000015']=dict(version='bond_hold_v1',backtests={'default':bt});hashes[str(path.relative_to(ROOT))]=hashlib.sha256(path.read_bytes()).hexdigest()
 result=dict(schema='active-strategy-backtests-v1',as_of='2026-10-31',assets=assets,input_hashes=hashes)
 (OUT/'summary.json').write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf8');pd.DataFrame(report).to_csv(OUT/'summary.csv',index=False)
 print(pd.DataFrame(report)[['code','version','start','end','annual_pct','max_drawdown_pct']].to_string(index=False))
def pack(curve,version,orders,years=None):
 values=np.r_[100000.,curve.equity.to_numpy()];ann=(values[-1]/100000)**(365.25/(curve.index[-1]-curve.index[0]).days)-1;dd=1-np.min(values/np.maximum.accumulate(values))
 note='10万元固定本金；次日开盘，单边0.1%滑点、佣金万一最低5元，空仓现金收益0。历史条件模拟。'
 if years:note=f'近{years}年估值参考。'+note if version!='star50_buffer_v2' else note
 if version==CSI500_VERSION:note+=' 2021年后年化4.83%，低于旧版7.80%；尚未证明样本外更优。'
 return dict(start=str(curve.index[0].date()),end=str(curve.index[-1].date()),annual_pct=ann*100,annual_method='CAGR',max_drawdown_pct=dd*100,total_pct=(values[-1]/100000-1)*100,orders=orders,note=note)
if __name__=='__main__':main()
