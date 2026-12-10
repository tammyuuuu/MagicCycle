"""Release regression against the locked Test T16_2_8 research outputs."""
from pathlib import Path
import unittest
from unittest.mock import patch

import numpy as np
import pandas as pd
from bs4 import BeautifulSoup

import config
from csi500_trend_strategy import STRATEGY_VERSION, frame
from monitor_universe import loaded
from strategies import analyze_asset
from today_cards import render_asset


ROOT = Path(__file__).resolve().parent
ITEM = next(item for item in config.TARGET_ETFS if item['code'] == '510500')


class Csi500TrendReleaseTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.reference = pd.read_csv(ROOT / 'test_fixtures/csi500_trend_test_daily.csv.gz',
                                    index_col='date', parse_dates=True)
        cls.prices = cls.reference[['close']]

    def test_daily_parity_and_no_lookahead(self):
        actual = frame(self.prices)
        expected = self.reference.dropna(subset=['T16_2_8'])
        actual = actual.loc[expected.index]
        for column, ref in [('instruction', 'T16_2_8'), ('position', 'trend_position')]:
            np.testing.assert_array_equal(actual[column], expected[ref])
        for column, ref in [('average', 'ma16'), ('upper', 'upper'), ('lower', 'lower'), ('prior_dd', 'prior_dd')]:
            np.testing.assert_allclose(actual[column], expected[ref], atol=1e-9, rtol=0)
        cut = '2026-11-30'
        pd.testing.assert_frame_equal(frame(self.prices.loc[:cut]).loc[expected.index[0]:], actual.loc[:cut])

    def test_failed_first_break_requires_reset_and_uses_preceding_sessions(self):
        closes = [100.] * 80 + [110.] * 16 + list(np.arange(109.8, 100.8, -.2)) + [108., 88., 109.]
        prices = pd.DataFrame({'close': closes}, index=pd.bdate_range('2020-01-01', periods=len(closes)))
        trend = frame(prices)
        self.assertTrue(trend['first'].iloc[80])
        self.assertFalse(trend.pullback_ok.iloc[80])
        self.assertTrue(trend.pullback_ok.iloc[-3])
        self.assertGreater(prices.close.iloc[-3], trend.upper.iloc[-3])
        self.assertEqual(trend.instruction.iloc[-3:].tolist(), [0, -1, 1])

    def test_strict_upper_and_inclusive_lower(self):
        for last, prior, expected in [(102., 98., 0), (98., 102., -1)]:
            closes = [100.] * 65 + [prior] + [100.] * 14 + [last]
            row = frame(pd.DataFrame({'close': closes})).iloc[-1]
            self.assertEqual(row.average, 100)
            self.assertEqual(row.instruction, expected)
            self.assertFalse(row['first'])

    def test_purchase_event_once_and_actual_position_independent(self):
        entry = self.prices.loc[:'2026-11-30']
        prices = self.prices
        flat = {'holding': False}
        held = {'holding': True}
        buy = analyze_asset(entry, ITEM, holding=flat)
        self.assertEqual(buy['status'], 'buy')
        self.assertTrue(buy['details']['new_buy_event'])
        self.assertEqual(buy['details']['new_money_fraction'], 1.0)
        self.assertEqual(analyze_asset(entry, ITEM, holding=held)['status'], 'watch')
        watch = analyze_asset(prices, ITEM, holding=flat)
        d = watch['details']
        self.assertEqual(d['theoretical_position'], 1)
        self.assertFalse(d['holding'])
        self.assertFalse(d['new_buy_event'])
        self.assertEqual(d['new_money_fraction'], 0.)
        self.assertEqual(watch['status'], 'watch')
        self.assertIn('不追买', watch['reason'])
        self.assertEqual(d['last_entry_date'], '2026-11-30')
        self.assertAlmostEqual(watch['metrics']['ma16'], 6.3584375)
        exit_prices = prices.copy()
        exit_prices.loc[pd.Timestamp('2026-12-11'), 'close'] = 5.
        self.assertEqual(analyze_asset(exit_prices, ITEM, holding=flat)['status'], 'watch')
        self.assertEqual(analyze_asset(exit_prices, ITEM, holding=held)['status'], 'exit')
        public_exit = analyze_asset(exit_prices, ITEM)
        self.assertEqual(public_exit['status'], 'exit')
        self.assertTrue(public_exit['details']['new_exit_event'])

    def test_valuation_missing_or_extreme_does_not_change_signal(self):
        entry = self.prices.loc[:'2026-11-30']
        days = pd.date_range(end='2026-10-31', periods=80, freq='ME').insert(80, pd.Timestamp('2026-11-27'))
        for order in [1, -1]:
            values = [{'date': str(day.date()), 'pe': 100 + order * i, 'pb': 100 + order * i}
                      for i, day in enumerate(days)]
            summary = analyze_asset(entry, dict(ITEM, valuation_history=values, pb_valuation_history=values))
            self.assertEqual(summary['status'], 'buy')
            self.assertGreaterEqual(summary['metrics']['pb_percentile'], 0.)
        short = analyze_asset(entry.iloc[-79:], ITEM)
        self.assertEqual(short['status'], 'watch')
        self.assertTrue(short['details']['insufficient_history'])
        stale = entry.copy()
        stale.attrs['stale_note'] = '过期'
        summary = analyze_asset(stale, ITEM)
        self.assertEqual(summary['status'], 'watch')
        self.assertFalse(summary['details']['new_buy_event'])

    def test_public_card_and_api(self):
        import app

        data = loaded()
        watch = analyze_asset(self.prices, ITEM)
        card = BeautifulSoup(render_asset(watch, data), 'html.parser').article
        self.assertEqual(card['data-event'], '')
        self.assertEqual(card['data-market-status'], 'watch')
        self.assertIn('实际空仓继续等待下一轮', card.get_text())
        self.assertIn('PE五年分位（参考）', card.get_text())
        for window, expected in [('1', ['18.40%', '-9.54%']), ('3', ['20.43%', '-8.03%']), ('5', ['12.50%', '-7.72%'])]:
            with self.subTest(window=window):
                self.assertEqual([e.text for e in card.select(f'[data-window="{window}"] dd')], expected)
        entry = analyze_asset(self.prices.loc[:'2026-11-30'], ITEM)
        buy_card = BeautifulSoup(render_asset(entry, data), 'html.parser').article
        self.assertEqual(buy_card['data-event'], 'buy')
        with app.app.test_client() as client, patch.object(app, '_load_data', return_value=(self.prices, ITEM)), \
                patch('valuation_data.attach_valuation', side_effect=lambda item, date: item):
            response = client.post('/api/decide', json={'etf': '510500', 'holding': False})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json['decision']['action'], 'watch')
        self.assertEqual(response.json['summary']['details']['strategy_version'], STRATEGY_VERSION)
