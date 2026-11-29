import copy,json,tempfile,unittest
from pathlib import Path
from unittest.mock import patch
from test_control_engine import layout,FakeHA
from nm_bridge import overview_generator as o, control_engine as m

class OverviewTests(unittest.TestCase):
 def setUp(self):
  self.tmp=tempfile.TemporaryDirectory();self.addCleanup(self.tmp.cleanup);self.layout=layout()
  class HA(FakeHA):
   def __init__(self):super().__init__();self.dashboards={}
   def call(self,method,**kw):
    if method=='lovelace/dashboards/list':return [{'url_path':p,'title':c.get('title',p),'mode':'storage'} for p,c in self.dashboards.items()]
    if method=='lovelace/config':return copy.deepcopy(self.dashboards[kw['url_path']])
    if method=='lovelace/dashboards/create':self.dashboards[kw['url_path']]={'views':[]};self.calls.append((method,kw));return {}
    if method=='lovelace/config/save':self.dashboards[kw['url_path']]=copy.deepcopy(kw['config']);self.calls.append((method,kw));return {}
    return super().call(method,**kw)
  self.ha=HA();self.engine=m.ControlEngine(self.tmp.name,lambda:self.layout,lambda:self.ha)
  self.payload=dict(confirm=True,project=self.layout['project'],fingerprint=m.digest(self.layout),revision=0,url_path='nm-studio-casa-test',title='Casa',entities=[w['entity_id'] for w in self.layout['widgets']],plans=[],operation='preview')
  self.addCleanup(patch.stopall);patch.object(o,'prepare').start();patch.object(o,'install_resource').start()
 def preview(self,**kw):return o.integration(self.engine,{**self.payload,**kw})
 def apply(self,**kw):
  p=self.preview(**kw);return self.preview(**kw,operation='apply',expected_fingerprint=p['fingerprint'])
 def test_preview_readonly_create_idempotent_and_standard_cards(self):
  self.preview();self.assertEqual(self.ha.dashboards,{})
  self.apply();self.assertTrue(self.preview()['unchanged']);self.assertFalse(self.ha.writes())
  cards=self.ha.dashboards[self.payload['url_path']]['views'][0]['sections'][1]['cards'];self.assertEqual(cards[1]['grid_options'],{'columns':6,'rows':'auto'})
 def test_absent_entities_excluded_and_forged_rejected(self):
  self.ha.states.pop();listed=self.preview(operation='list');self.assertEqual(len(listed['devices']),2);self.assertEqual(listed['excluded'],1)
  with self.assertRaisesRegex(ValueError,'non esiste'):self.preview()
  self.assertEqual(self.ha.dashboards,{})
 def test_manual_edit_and_deleted_views_survive_updates(self):
  self.apply();current=self.ha.dashboards[self.payload['url_path']];current['views'][0]['title']='Personalizzata';current['views'][0]['sections'][0]['cards'].append({'type':'markdown','content':'Mia card'})
  before=copy.deepcopy(current);self.layout['widgets'][0]['name']='Nuovo nome';self.payload['fingerprint']=m.digest(self.layout)
  self.assertEqual(self.preview()['preserved'],['Personalizzata']);self.apply();self.assertEqual(current,before);self.assertEqual(self.ha.dashboards[self.payload['url_path']],before)
  self.ha.dashboards[self.payload['url_path']]['views']=[]
  with self.assertRaisesRegex(ValueError,'Nessuna vista'):self.apply()
 def test_stale_preview_and_previous_unmanaged_dashboard(self):
  self.apply();p=self.preview();self.ha.dashboards[self.payload['url_path']]['title']='Manuale'
  with self.assertRaisesRegex(ValueError,'Anteprima cambiata'):self.preview(operation='apply',expected_fingerprint=p['fingerprint'])
  self.payload['url_path']='plancia-esistente';self.ha.dashboards['plancia-esistente']={'views':[{'path':'mia','cards':[{'type':'markdown','content':'Originale'}]}]};self.apply()
  self.assertEqual(self.ha.dashboards['plancia-esistente']['views'][0]['cards'][0]['content'],'Originale')
  self.assertTrue(list((Path(self.tmp.name)/'nm_overview_backups').glob('plancia-esistente-*.json')))
 def test_schemas_only_link_to_existing_views_and_missing_entities_are_documentation(self):
  plan={'id':'plant','name':'Centrale','kind':'schematic','points':[{'label':'Pompa','x':20,'y':30,'symbol':'pump','device':'missing'}],'pipes':[]}
  self.engine.features.diagram_path(self.layout['project']).write_text(json.dumps({'plans':[plan]}))
  self.payload['plans']=['plant'];self.apply();current=self.ha.dashboards[self.payload['url_path']];self.assertEqual(len(current['views']),2)
  self.assertEqual(current['views'][1]['cards'][0]['points'][0]['entity'],'')
  current['views'].pop();self.apply();current=self.ha.dashboards[self.payload['url_path']]
  self.assertEqual(len(current['views']),1);self.assertNotIn('navigation_path',json.dumps(current))
 def test_empty_and_invalid_selection_blocked(self):
  for extra in [{'entities':[]},{'plans':['missing']},{'url_path':'../bad'},{'entities':['light.nm_lab_lamp']*2}]:
   with self.assertRaises(ValueError):self.preview(**extra)
  self.assertEqual(self.ha.dashboards,{})
 def test_room_summaries_use_only_selected_entities_and_full_room_paths(self):
  self.layout['widgets'][0]['room']='Casa / Terra / Studio'
  self.layout['widgets'][1]['room']='Casa / Primo / Studio'
  self.payload['entities']=[w['entity_id'] for w in self.layout['widgets'][:2]]
  dashboard,_=o.build(self.layout,self.ha.states,[],self.payload,self.tmp.name)
  sections=dashboard['views'][0]['sections']
  self.assertEqual(sections[0]['cards'][0]['scope'],'home')
  self.assertEqual([e['entity'] for e in sections[0]['cards'][0]['entities']],self.payload['entities'])
  summaries=[s['cards'][0] for s in sections[1:]]
  self.assertEqual(len(summaries),2)
  self.assertTrue(all(s['type']=='custom:nm-room-card' for s in summaries))
  self.assertEqual([s['room'] for s in summaries],['Casa / Terra / Studio','Casa / Primo / Studio'])
  self.assertEqual([s['entities'][0]['entity'] for s in summaries],self.payload['entities'])
  self.assertEqual(len(sections[1]['cards']),2)
 def test_summary_only_installs_resource_without_helpers_or_commands(self):
  from nm_bridge import climate_cards
  with patch.object(climate_cards,'install_resource') as install:
   climate_cards.prepare({'cards':[{'type':'custom:nm-room-card','entities':[{'entity':'sensor.temperature'}]}]},self.ha,root=self.tmp.name)
   install.assert_called_once()
  self.assertEqual(self.ha.calls,[])
 def test_preparation_does_not_modify_retained_manual_views(self):
  self.payload['url_path']='plancia-manuale'
  manual={'path':'mia','cards':[{'type':'custom:nm-device-card','entity':'light.custom','schedule':{'days':['input_text.custom']}}]}
  self.ha.dashboards['plancia-manuale']={'views':[copy.deepcopy(manual)]}
  def mutate(config,ws,root):
   for view in config['views']:view['prepared']=True
  o.prepare.side_effect=mutate
  self.apply()
  saved=self.ha.dashboards['plancia-manuale']['views']
  self.assertEqual(saved[0],manual)
  self.assertTrue(saved[1]['prepared'])

 def test_group_members_survive_generation_without_creating_member_commands(self):
  widget=self.layout['widgets'][0]
  widget.update(type='light',command_mode='off_only',group_members=['light.member'])
  dashboard,_=o.build(self.layout,self.ha.states,[],self.payload,self.tmp.name)
  cards=[c for section in dashboard['views'][0]['sections'] for c in section['cards']]
  card=next(c for c in cards if c.get('entity')==widget['entity_id'])
  self.assertEqual(card['group_members'],['light.member'])
  self.assertEqual(card['actions'],['off'])
  self.assertTrue(card['command_only'])
  self.assertFalse(any(c.get('entity')=='light.member' for c in cards))
