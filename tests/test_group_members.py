import unittest
from nm_bridge.widget_layout import validate
from nm_bridge.climate_cards import configure_command

class GroupMembersTests(unittest.TestCase):
    def payload(self, **changes):
        widget = {'type':'cover','name':'Generale','room':'Casa','fields':{'command':'1/0/1'},'entity_id':'cover.general','collective':True,'group_members':['cover.one','cover.two']}
        widget.update(changes)
        return {'version':1,'project':'a'*64,'widgets':[widget]}

    def test_members_persist_and_card_command_stays_on_general(self):
        clean=validate(self.payload())
        self.assertEqual(validate(clean),clean)
        card=configure_command({'entity':'cover.general'},clean['widgets'][0])
        self.assertEqual(card['entity'],'cover.general')
        self.assertEqual(card['group_members'],['cover.one','cover.two'])
        self.assertEqual(card['actions'],['open','stop','close'])

    def test_invalid_members_and_conflicting_feedback_rejected(self):
        for changes in ({'group_members':['cover.general']},{'group_members':['light.one']},{'group_members':['cover.one']*2},{'group_members':'cover.one'},{'collective':False},{'collective':'true'},{'fields':{'command':'1/0/1','position_feedback':'1/0/2'}}):
            with self.subTest(changes=changes), self.assertRaises(ValueError):validate(self.payload(**changes))

    def test_off_total_accepts_light_members_without_feedback_writes(self):
        clean=validate(self.payload(type='light',entity_id='light.off',collective=False,command_mode='off_only',group_members=['light.one','switch.two']))
        card=configure_command({'entity':'light.off'},clean['widgets'][0])
        self.assertEqual(card['actions'],['off'])
        self.assertEqual(card['group_members'],['light.one','switch.two'])
