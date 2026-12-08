from pathlib import Path
import unittest
from unittest.mock import patch

import numpy as np
import pandas as pd

import config
from star50_event_strategy import ID, OLD_VERSION, VERSION, frame, legacy_frame, replay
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
        f, r = legacy_frame(self.data), self.reference
        self.assertTrue(f.index.equals(r.index))
        for actual, expected in [('raw','raw_target'),('event','raw_new_buy'),('next_day','next_day'),
                                 ('weak','below_exit_line'),('position','target')]:
            np.testing.assert_array_equal(f[actual],r[expected])
        shown = np.select([f.entry_allowed,f.weak,f.position.eq(1)],['买入','退出','观察／持有'],default='观察')
        np.testing.assert_array_equal(shown,r.next_display)
        summary, curve, trades = replay(self.data,self.data.index[0],OLD_VERSION)
        self.assertEqual(summary['orders'],57)
        for col in ('cash','quantity','equity'):
            np.testing.assert_allclose(curve[col],r.loc[curve.index,col],atol=1e-6,rtol=0)
        self.assertEqual([o['date'] for o in trades if o['date']>='2026-11-12'],['2026-11-12'])

    def test_daily_boundaries_and_no_memory(self):
        self.assertEqual(self.item['broad_strategy'],ID)
        for last, expected in [(102,'watch'),(102.01,'buy'),(98,'exit'),(98.01,'watch'),(97,'exit')]:
            for prefix in ([80.]*20,[120.]*20):
                data=self.data.iloc[:36].copy()
                data['close']=prefix+[100.]*14+[200-last,last]
                result=analyze_asset(data,self.item)
                self.assertEqual(result['status'],expected)
                self.assertEqual(result['details']['target_exposure'],{'buy':1,'exit':0}.get(expected))
                self.assertNotIn('next_window_day',result['details'])
        data=self.data.iloc[:20].copy()
        data['close']=[100.]*16+[105.,95.,105.,100.]
        f=frame(data)
        np.testing.assert_equal(f.position.tail(4).to_numpy(),[1.,0.,1.,np.nan])
        self.assertEqual(analyze_asset(data.head(15),self.item)['status'],'watch')

    def test_published_basis(self):
        from today_cards import basis
        summary=analyze_asset(self.data,self.item)
        html=basis('588000',summary,None,'科创50','ETF')
        for value in ['5.95%', '14.48%', '7.88%', '27／26', '102%', '98%', VERSION]:
            self.assertIn(value,html)
        self.assertNotIn('窗口',html)

    def test_public_endpoints_and_replay(self):
        import app
        with app.app.test_client() as client, patch.object(app,'_load_data',return_value=(self.data,self.item)):
            for endpoint in ('alerts','decide'):
                payload = client.post('/api/'+endpoint,json={'etf':'588000','holding':True}).get_json()
                summary = (payload[0] if endpoint=='alerts' else payload)['summary']
                self.assertEqual(summary['details']['strategy_version'],VERSION)
                self.assertNotIn('next_window_day',summary['details'])
            for version, orders in [(VERSION,62),(OLD_VERSION,57)]:
                payload=client.post('/api/backtest',json={'etf':'588000','version':version}).get_json()
                self.assertEqual(payload['engine'],version)
                self.assertEqual(payload['strategy']['orders'],orders)
