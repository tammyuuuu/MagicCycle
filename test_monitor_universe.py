import unittest
from monitor_universe import ASSETS, loaded, band

class PersonalMonitorTests(unittest.TestCase):
    def test_band_boundaries_and_memory(self):
        rows=[[str(i),100] for i in range(16)]
        self.assertFalse(band(rows)['held'])
        rows.append(['16',104])
        self.assertTrue(band(rows)['held'])
        rows.append(['17',101])
        self.assertEqual(band(rows)['event'],['16','进入'])
        rows.append(['18',96])
        self.assertFalse(band(rows)['held'])

    def test_distribution_is_part_of_signal_only(self):
        rows=[[str(i),10,0] for i in range(16)]+[['16',11,0],['17',9,2]]
        state=band(rows,True)
        self.assertTrue(state['held'])
        self.assertAlmostEqual(state['value'],1.1)
        self.assertEqual(rows[-1][1],9)

    def test_frozen_products(self):
        self.assertEqual(ASSETS['有色金属']['otc'],'004433')
        self.assertEqual(ASSETS['通信设备']['exchange_etf'],'515880')
        self.assertEqual(len(ASSETS),8)
        self.assertTrue({'515880','004433','561380','932056'}<=loaded()['states'].keys())
