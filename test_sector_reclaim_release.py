from pathlib import Path
import unittest
from unittest.mock import patch

import numpy as np
import pandas as pd
import app
import config
from industry_strategy import RECLAIM_VERSION, STRATEGY_VERSION, reclaim_frame
from strategies import analyze_asset


class ReleaseTests(unittest.TestCase):
    def test_reference_and_active_endpoints(self):
        data=pd.read_csv(Path(__file__).parent/'test_fixtures/sector_reclaim_reference.csv',index_col='date',parse_dates=True)
        item={**next(i for i in config.TARGET_ETFS if i['code']=='588170'),
              'strategy_mode':'legacy', 'industry_profile':{'exit_rule':RECLAIM_VERSION}}
        f=reclaim_frame(data)
        np.testing.assert_array_equal(f.target,data.expected_target)
        np.testing.assert_array_equal(f.entry_allowed,data.expected_entry)
        for i in np.flatnonzero(data.expected_target.diff().fillna(0)):
            s=analyze_asset(data.iloc[:i+1],item)
            self.assertEqual(s['status'],{1:'buy',.5:'reduce',0:'exit'}[data.expected_target.iloc[i]])
            self.assertEqual(s['details']['strategy_version'],RECLAIM_VERSION)
        with app.app.test_client() as client, patch.object(app,'_load_data',return_value=(data,item)), \
                patch('monitor_universe.TIMING_SPECS',{}), patch('config.TARGET_ETFS',[item]):
            for endpoint in ('alerts','decide'):
                payload=client.post('/api/'+endpoint,json={'etf':'588170','holding':True}).get_json()
                summary=(payload[0] if endpoint=='alerts' else payload)['summary']
                self.assertEqual(summary['details']['activated_on'],'2026-11-29')
                self.assertEqual(summary['details']['strategy_version'],RECLAIM_VERSION)
            for v,count,annual in [(RECLAIM_VERSION,41,64.95),(STRATEGY_VERSION,54,43.21)]:
                r=client.post('/api/backtest',json={'etf':'588170','version':v}).get_json()
                self.assertEqual(r['strategy']['orders'],count)
                self.assertAlmostEqual(r['strategy']['annual_pct'],annual,places=2)
