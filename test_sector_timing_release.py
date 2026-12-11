from pathlib import Path
from unittest.mock import patch
import unittest

import numpy as np
import pandas as pd
from bs4 import BeautifulSoup

from sector_timing_replay import Rule, indicators
from sector_timing_strategy import ACTIVE_FROM, SPECS, backtests, frame, observation, reference, state, summary


class SectorTimingReleaseTests(unittest.TestCase):
    def test_unshifted_rules_and_continuous_replay_match_test(self):
        path = Path(__file__).with_name('test_fixtures')/'sector_timing_signals.csv.gz'
        expected = pd.read_csv(path, parse_dates=['date'], index_col='date')
        for code, spec in SPECS.items():
            with self.subTest(code=code):
                ref = expected[expected.asset==spec['asset']]
                actual, latest = observation(code, reference(code))
                pairs = {'above':'above','first':'first','weak_streak':'weak_streak','cycle_active':'cycle_active',
                         'cooldown':'remaining_blocked_sessions_incl_today','raw_entry':'raw_entry',
                         'sim_eligible':'entry_if_flat_and_liquid','exit_if_held':'exit_if_held',
                         'sim_held':'sim_held','sim_action':'sim_action'}
                for left, right in pairs.items():
                    np.testing.assert_array_equal(actual.loc[ref.index,left], ref[right], err_msg=left)
                for left,right in [('upper','upper'),('lower','lower'),('prior_drop_pct','dd_pct')]:
                    np.testing.assert_allclose(actual.loc[ref.index,left],ref[right],atol=1e-9,rtol=0)
                snap=spec['asof_snapshot']
                self.assertEqual(latest['day'],snap['signal_date'])
                self.assertEqual(latest['sim_eligible'],snap['flat_eligible'])
                self.assertEqual(latest['last_sim_signal'],snap['last_signal'])
                self.assertAlmostEqual(latest['value'],snap['signal_close'])

    def test_tele_two_consecutive_weaks_and_recovery_reset(self):
        r=Rule(**SPECS['515880']['params'])
        close=pd.Series([100.]*80+[85.,100.,85.,85.])
        flags=indicators(close,r)
        self.assertEqual(flags.weak_streak.tail(4).tolist(),[1,0,1,2])
        self.assertEqual(flags.exit_if_held.tail(4).tolist(),[False,False,False,True])

    def test_source_freshness_and_no_fund_fill_lag_on_etf_signal(self):
        updates={'515880':[[ACTIVE_FROM,.450]],
                 '004433':[[ACTIVE_FROM,1.31,.02,'开放申购','开放赎回']]}
        curr=state('515880',updates,ACTIVE_FROM,{})
        self.assertTrue(curr['valid'])
        self.assertEqual(curr['day'],ACTIVE_FROM)
        self.assertEqual(curr['theory_day'],'2026-12-10')
        self.assertEqual(summary('515880',curr,holding=False)['status'],'buy')
        self.assertEqual(summary('515880',curr,holding=True)['status'],'watch')
        self.assertEqual(summary('515880',curr,holding=False,pending=True)['status'],'watch')
        self.assertEqual(state('004433',{},ACTIVE_FROM,{})['valid'],False)
        metal=frame('004433',{'004433':updates['004433']},ACTIVE_FROM)
        self.assertAlmostEqual(metal.close.iloc[-1],metal.close.iloc[-2]*(1.31+.02)/1.2955)
        self.assertEqual(state('515880',updates,ACTIVE_FROM,{'515880':'provider'})['valid'],False)

    def test_semi_actual_cooldown_uses_trading_sessions_and_full_exit(self):
        s=state('588170',{},'2026-12-10',{})
        s.update(day=ACTIVE_FROM,raw_entry=True,exit_if_held=False,
                 sessions=['2026-12-03','2026-12-04','2026-12-07','2026-12-08','2026-12-09','2026-12-10',ACTIVE_FROM])
        self.assertEqual(summary('588170',s,holding=False,last_exit_signal='2026-12-04')['status'],'watch')
        self.assertEqual(summary('588170',s,holding=False,last_exit_signal='2026-12-03')['status'],'buy')
        s.update(raw_entry=False,exit_if_held=True,new_exit=True)
        self.assertEqual(summary('588170',s,holding=True)['status'],'exit')
        self.assertEqual(summary('588170',s,holding=False)['status'],'watch')
        self.assertEqual(summary('588170',s,holding=True,pending=True)['status'],'watch')

    def test_cards_api_and_no_pre_activation_signal(self):
        import app
        import monitor_universe
        from today_cards import render_asset

        data=monitor_universe.loaded()
        data['states']={**data['states'],**{c:state(c,{},'2026-12-10',{}) for c in SPECS}}
        with app.app.test_client() as client, patch.object(monitor_universe,'loaded',return_value=data):
            for code in SPECS:
                row=summary(code,data['states'][code])
                self.assertEqual(row['status'],'watch')
                html=BeautifulSoup(render_asset(row,data),'html.parser').article
                self.assertEqual(html['data-event'],'')
                for year,r in backtests(code).items():
                    self.assertEqual([x.text for x in html.select(f'[data-window="{year}"] dd')],
                                     [f"{r['annual_pct']:.2f}%",f"{-r['max_drawdown_pct']:.2f}%"])
                    response=client.post('/api/backtest',json={'etf':code,'years':year})
                    self.assertEqual(response.json['engine'],SPECS[code]['selected'])
                if code=='588170':
                    self.assertIn('950125 指数代理',html.get_text())
                decision=client.post('/api/decide',json={'etf':code,'holding':False}).json
                self.assertEqual(decision['summary']['details']['strategy_version'],SPECS[code]['selected'])
                alert=client.post('/api/alerts',json={'etf':code,'market_cards':True}).json
                self.assertEqual(alert[0]['summary']['details']['strategy_version'],SPECS[code]['selected'])
