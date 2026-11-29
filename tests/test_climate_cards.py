import copy
import json
import tempfile
import unittest
from datetime import datetime,timezone,timedelta
from pathlib import Path
from nm_bridge import climate_cards as c, control_engine as m
from test_control_engine import FakeHA,layout

class ClimateCardsTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory();self.addCleanup(self.tmp.cleanup)
        self.ha=FakeHA();self.layout=layout();self.engine=m.ControlEngine(self.tmp.name,lambda:copy.deepcopy(self.layout),lambda:self.ha)
        self.now=datetime(2026,11,16,7,0,20,tzinfo=timezone.utc)
        self.ids=['input_text.day'+str(i) for i in range(7)]
        self.row={'project':self.layout['project'],'entity':'climate.sala','days':self.ids,'commit':'input_text.commit'}
        c.write({'abc':self.row},self.tmp.name)
        self.version='a'*32
        for eid in self.ids:self.ha.states.append({'entity_id':eid,'state':json.dumps({'v':self.version,'s':[['08:00',22]]}),'attributes':{}})
        self.ha.states.append({'entity_id':'input_text.commit','state':json.dumps({'v':self.version,'enabled':True}),'last_changed':(self.now-timedelta(minutes=2)).isoformat(),'attributes':{}})
    def test_command_only_is_conservative_and_restricts_actions(self):
        self.assertTrue(c.command_only({'type':'light','command_mode':'off_only'}))
        group={'type':'cover','name':'Tapparelle generale','fields':{'command':'1/2/0'}}
        card=c.configure_command({},group)
        self.assertEqual(card,{'command_only':True,'actions':['open','stop','close']})
        self.assertFalse(c.command_only({**group,'fields':{'position_feedback':'1/2/1'}}))
        self.assertFalse(c.command_only({**group,'name':'Tapparella cucina'}))
        self.assertFalse(c.command_only({'type':'light','name':'Luci generali'}))

    def test_upgrade_refreshes_only_preexisting_floorplan_resource(self):
        from unittest.mock import Mock, patch
        ws=Mock()
        with patch.object(c,'read',return_value={}), patch('nm_bridge.diagram_publisher.install_resource') as install:
            ws.call.return_value=[]
            c.upgrade(ws,self.tmp.name)
            install.assert_not_called()
            ws.call.return_value=[{'url':'/local/nm-control/nm-floorplan-card-5.34.1.js'}]
            c.upgrade(ws,self.tmp.name)
            install.assert_called_once_with(ws)
            self.assertTrue(all(call.args==('lovelace/resources',) for call in ws.call.call_args_list))

    def hold(self, until=None, resume=False, temperature=23):
        self.ha.states[-1]['state']=json.dumps({'v':self.version,'enabled':True,'hold':{'id':'c'*32,'temperature':temperature,'until':until or (self.now+timedelta(hours=2)).timestamp(),'resume':resume}})

    def test_hold_suppresses_week_and_survives_engine_restart(self):
        self.hold()
        self.engine.tick(self.now)
        self.engine.tick(self.now+timedelta(seconds=10))
        restarted=m.ControlEngine(self.tmp.name,lambda:copy.deepcopy(self.layout),lambda:self.ha)
        restarted.tick(self.now+timedelta(minutes=1))
        self.assertEqual([w['service_data'] for w in self.ha.writes()],[{'temperature':23}])
        restarted.tick(self.now+timedelta(hours=3))
        restarted.tick(self.now+timedelta(hours=3,seconds=10))
        self.assertEqual([w['service_data'] for w in self.ha.writes()],[{'temperature':23},{'temperature':22}])

    def test_resume_uses_current_slot_not_temperature_before_hold(self):
        for s in self.ha.states:
            if s['entity_id'] in self.ids:s['state']=json.dumps({'v':self.version,'s':[['08:00',22],['09:00',19]]})
        self.hold();self.engine.tick(self.now)
        self.hold(resume=True);self.engine.tick(self.now+timedelta(hours=1))
        self.assertEqual(self.ha.writes()[-1]['service_data'],{'temperature':19})
        self.engine.tick(self.now+timedelta(hours=1,seconds=10))
        self.assertEqual(len(self.ha.writes()),2)

    def test_stale_hold_does_not_send_after_downtime(self):
        self.hold(until=(self.now-timedelta(hours=1)).timestamp())
        self.engine.tick(self.now+timedelta(minutes=5))
        self.assertEqual(self.ha.writes(),[])

    def test_pausing_cancels_hold_without_restoring_or_commanding(self):
        self.hold();self.engine.tick(self.now)
        state=json.loads(self.ha.states[-1]['state']);state['enabled']=False;self.ha.states[-1]['state']=json.dumps(state)
        self.engine.tick(self.now+timedelta(hours=3))
        self.assertEqual(len(self.ha.writes()),1)

    def test_invalid_hold_blocks_program_and_has_diagnostic(self):
        for until,temp in [(float('nan'),23),((self.now+timedelta(days=2)).timestamp(),23),((self.now+timedelta(hours=1)).timestamp(),1000)]:
            self.hold(until=until,temperature=temp);self.engine.tick(self.now)
        self.assertEqual(self.ha.writes(),[])

    def test_ambiguous_hold_send_is_not_retried(self):
        self.hold();original=self.ha.call
        def fail(method,**kw):
            if method=='call_service' and kw.get('domain')=='climate':raise RuntimeError('Connection lost')
            return original(method,**kw)
        self.ha.call=fail;self.engine.tick(self.now)
        self.ha.call=original;self.engine.tick(self.now+timedelta(seconds=10))
        self.assertEqual(self.ha.writes(),[])

    def test_week_runs_in_existing_engine_and_is_deduplicated(self):
        self.engine.tick(self.now);self.engine.tick(self.now)
        self.assertEqual(len(self.ha.writes()),1)
        self.assertEqual(self.ha.writes()[0]['service'],'set_temperature')
        self.assertEqual(self.ha.writes()[0]['service_data'],{'temperature':22})
        snap=self.engine.snapshot();self.assertEqual(snap['records'][0]['source'],'ha_card')
    def test_partial_write_and_paused_program_never_execute(self):
        self.ha.states[-1]['state']=json.dumps({'v':'b'*32,'enabled':True})
        self.engine.tick(self.now);self.assertEqual(self.ha.writes(),[])
        self.ha.states[-1]['state']=json.dumps({'v':self.version,'enabled':False})
        self.engine.tick(self.now);self.assertEqual(self.ha.writes(),[])
    def test_invalid_temperature_and_other_project_are_not_executed(self):
        self.ha.states[3]['state']=json.dumps({'v':self.version,'s':[['08:00',1000]]})
        self.engine.tick(self.now);self.assertEqual(self.ha.writes(),[])
        self.layout['project']='b'*64
        self.assertEqual(c.records(self.tmp.name,self.layout,self.ha.states,m.binding),[])
    def test_activation_does_not_replay_previous_slot(self):
        self.ha.states[-1]['last_changed']=self.now.isoformat()
        self.engine.tick(self.now);self.assertEqual(self.ha.writes(),[])
    def test_existing_nm_schedule_takes_precedence(self):
        record={'id':'nm','kind':'schedule','name':'Existing','room':'Casa','enabled':True,'activated_at':(self.now-timedelta(days=1)).isoformat(),'actions':[{'device':m.binding(self.layout['widgets'][2]),'action':'temperature','value':18}],'triggers':[{'id':'t','kind':'time','time':'08:00','days':[0]}]}
        self.engine.write({'version':1,'revision':0,'projects':{self.layout['project']:[record]}})
        self.engine.tick(self.now);self.assertEqual(len(self.ha.writes()),1);self.assertEqual(self.ha.writes()[0]['service_data'],{'temperature':18})
    def test_provisioning_is_idempotent_preserves_manual_options_and_never_commands(self):
        class Client:
            def __init__(self):self.created=[]
            def call(self,method,**args):
                if method=='input_text/create':self.created.append(args);return {'id':args['name']}
                if method=='call_service':
                    assert args['domain']=='input_text'
                    return {}
                if method=='lovelace/resources':return []
                if method=='lovelace/resources/create':return {}
                raise AssertionError(method)
        ws=Client();card=c.config('b'*64,'climate.other','Other');card['filter_alarm']='binary_sensor.manual'
        with tempfile.TemporaryDirectory() as root:
            c.prepare(card,ws,root,root);c.prepare(card,ws,root,root)
            self.assertEqual(len(ws.created),17);self.assertEqual(len(card['schedule']['days']),7)
            self.assertEqual(card['filter_alarm'],'binary_sensor.manual')
            self.assertTrue((Path(root)/'www/nm-control/nm-climate-card-5.52.0.js').exists())

