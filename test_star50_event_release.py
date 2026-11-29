from pathlib import Path
import unittest
from unittest.mock import patch

import numpy as np
import pandas as pd

import config
from star50_event_strategy import ID, OLD_VERSION, VERSION, frame, replay
from strategies import analyze_asset

ROOT = Path(__file__).resolve().parent
PRICES = ROOT/'reference_price_inputs/star50_event7_20261127.csv'


class Star50Release(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.data = pd.read_csv(PRICES,index_col='date',parse_dates=True)
        cls.reference = pd.read_csv(ROOT/'test_fixtures/star50_event7_daily.csv.gz',index_col='date',parse_dates=True)
        cls.item = next(i for i in config.TARGET_ETFS if i['code']=='588000')

    def test_daily_research_and_account_parity(self):
        f, r = frame(self.data), self.reference
        self.assertTrue(f.index.equals(r.index))
        for actual, expected in [('raw','raw_target'),('event','raw_new_buy'),('next_day','next_day'),
                                 ('weak','below_exit_line'),('position','target')]:
            np.testing.assert_array_equal(f[actual],r[expected])
        shown = np.select([f.entry_allowed,f.weak,f.position.eq(1)],['买入','退出','观察／持有'],default='观察')
        np.testing.assert_array_equal(shown,r.next_display)
        summary, curve, trades = replay(self.data,self.data.index[0])
        self.assertEqual(summary['orders'],57)
        for col in ('cash','quantity','equity'):
            np.testing.assert_allclose(curve[col],r.loc[curve.index,col],atol=1e-6,rtol=0)
        self.assertEqual([o['date'] for o in trades if o['date']>='2026-11-12'],['2026-11-12'])

    def test_cold_restart_and_window_expiry(self):
        self.assertEqual(self.item['broad_strategy'],ID)
        r = self.reference
        boundary = (r.day_at_open==7) & ~r.raw_new_buy
        for date in ['2026-11-16','2026-11-19','2026-11-25','2026-11-27',
                     r[boundary & r.below_exit_line].index[-1],
                     r[boundary & ~r.below_exit_line].index[-1]]:
            fresh = pd.read_csv(PRICES,index_col='date',parse_dates=True).loc[:date]
            summary = analyze_asset(fresh,self.item)
            expected = r.loc[date]
            self.assertEqual(summary['details']['next_window_day'],expected.next_day)
            self.assertEqual(summary['details']['target_exposure'],expected.target)
            self.assertEqual(summary['action'],expected.next_display.split('／')[0])
        idx = pd.bdate_range('2026-01-01',periods=27)
        # Event at 16, weak at 19, neutral at the expiry close, then weak at 25.
        close = [100.]*16+[105.,104.,103.,95.,100.,100.,100.,100.,100.,94.,94.]
        f = frame(pd.DataFrame({'close':close},index=idx))
        self.assertEqual(f.next_day.iloc[16:24].tolist(),[1,2,3,4,5,6,7,0])
        self.assertTrue(f.weak.iloc[19])
        self.assertEqual(f.position.iloc[23:26].tolist(),[1,1,0])

    def test_public_endpoints_and_forward_comparison(self):
        import app
        with app.app.test_client() as client, patch.object(app,'_load_data',return_value=(self.data,self.item)):
            for endpoint in ('alerts','decide'):
                payload = client.post('/api/'+endpoint,json={'etf':'588000','holding':True}).get_json()
                summary = (payload[0] if endpoint=='alerts' else payload)['summary']
                self.assertEqual(summary['details']['strategy_version'],VERSION)
                self.assertEqual(summary['details']['next_window_day'],1)
                self.assertEqual(summary['details']['post_activation'],{})
            for version, orders in [(VERSION,57),(OLD_VERSION,62)]:
                payload=client.post('/api/backtest',json={'etf':'588000','version':version}).get_json()
                self.assertEqual(payload['engine'],version)
                self.assertEqual(payload['strategy']['orders'],orders)
        future=self.data.iloc[-2:].copy()
        future.index=pd.to_datetime(['2026-11-30','2026-12-01'])
        result=analyze_asset(pd.concat([self.data,future]),self.item)
        tracking=result['details']['post_activation']
        self.assertEqual(set(tracking),{VERSION,OLD_VERSION})
        self.assertTrue(all(row['start']=='2026-11-30' for row in tracking.values()))
