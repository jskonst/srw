"""Production build smoke. Mocked gaze exercises timing, not human eye accuracy."""
import functools
import json
import http.server
import os
from pathlib import Path
import threading
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright, expect

DIST=Path(__file__).resolve().parents[1]/"dist"
MOCK_SCRIPT="""
(() => {
 let listener=()=>{}, timer, point=null, video;
 window.mockPoint=p=>point=p;window.mockAuto=true;window.mockEmit=p=>{point=p;listener(p)};
 window.mockFace=false;
 let samples=[];
 window.mockRecords=0;
 window.mockStopped=false;
 const t={
 params:{},
 saveDataAcrossSessions(){return t}, applyKalmanFilter(){return t},
 getRegression(){return [{init(){samples=[];window.mockRecords=0},getData(){return samples}}]},
 setGazeListener(f){listener=f;return t}, clearGazeListener(){listener=()=>{};return t},
 removeMouseEventListeners(){return t}, recordScreenPosition(){if(point||window.mockFace){samples.push({});if(samples.length>50)samples.shift();window.mockRecords++;}return t},
 async begin(){
  const stream=await navigator.mediaDevices.getUserMedia({video:true,audio:false});
  video=document.createElement('video');video.id='webgazerVideoFeed';video.hidden=true;video.srcObject=stream;
  window.mockTrack=stream.getVideoTracks()[0];Object.defineProperty(video,'currentTime',{get:()=>window.mockFrozen?0:Math.floor(performance.now()/90)/10});video.muted=true;video.playsInline=true;document.body.append(video);await video.play();
  timer=setInterval(()=>{if(window.mockAuto)listener(point)},120);
 },
 pause(){clearInterval(timer);return t},
 end(){window.mockStopped=true;video?.remove();return t}
 };window.webgazer=t;
})();
"""

class Quiet(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, subpath="/", **kwargs):
        self.subpath=subpath
        super().__init__(*args, **kwargs)
    def log_message(self, *_): pass
    def translate_path(self, path):
        # A project Pages site only owns its prefix. A broken absolute asset
        # path must fail here rather than accidentally loading from the root.
        pathname=urlsplit(path).path
        if self.subpath!="/":
            if pathname==self.subpath.rstrip("/"):
                pathname="/"
            elif pathname.startswith(self.subpath):
                pathname="/"+pathname[len(self.subpath):]
            else:
                return str(DIST/".invalid-outside-prefix")
        return super().translate_path(pathname)

def move_to(page, selector):
    box=page.locator(selector).bounding_box()
    page.mouse.move(box["x"]+box["width"]/2, box["y"]+box["height"]/2)

def toggle_debug(page, opened):
    details=page.locator(".record-controls")
    if (details.get_attribute("open") is not None)!=opened:
        details.locator("summary").click()

def start_log(page):
    toggle_debug(page,True)
    expect(page.locator(".record-controls")).to_contain_text("персональные координаты")
    expect(page.get_by_role("button",name="Скачать JSON")).to_be_disabled()
    page.get_by_role("button",name="Начать запись").click()
    toggle_debug(page,False)

def stop_download_log(page):
    toggle_debug(page,True)
    page.get_by_role("button",name="Остановить запись").click()
    with page.expect_download() as downloaded:
        page.get_by_role("button",name="Скачать JSON").click()
    data=json.loads(Path(downloaded.value.path()).read_text())
    assert data["schema"]=="srw-gaze-diagnostic-v1"
    assert data["status"]["active"] is False
    assert data["events"] and all(e["tMs"]>=0 for e in data["events"])
    assert [e["tMs"] for e in data["events"]]==sorted(e["tMs"] for e in data["events"])
    # No selected card IDs/text, photo, audio, face features, absolute time, raw UA/device labels.
    for e in data["events"]:
        assert not any(k in e for k in ("video","audio","image","landmarks","speech","request","card","text","timestamp","userAgent","deviceId"))
    assert "userAgent" not in data["capabilities"]
    return data

def run(browser, url):
    context=browser.new_context(viewport={"width":1280,"height":920},permissions=["camera"])
    page=context.new_page()
    errors=[]
    page.on("pageerror",lambda e: errors.append(str(e)))
    outside=[]
    page.on("request",lambda req: outside.append(req.url) if not req.url.startswith((url,"blob:","data:")) else None)
    page.clock.install()
    page.goto(url)
    page.get_by_label("Расположение карточек").select_option("classic")
    expect(page.get_by_role("heading",name="Доска общения")).to_be_visible()
    expect(page.get_by_label('Режим выбора')).to_have_value('direct')
    expect(page.get_by_role('combobox',name='Движок взгляда')).to_have_value('webeyetrack')
    page.get_by_label('Режим выбора').select_option('confirm')
    page.get_by_role('combobox',name='Движок взгляда').select_option('webgazer')
    assert page.request.get(url+"licenses/index.html").ok
    provenance=page.request.get(url+"licenses/build-source.json")
    assert provenance.ok and provenance.json()["webgazer"]["version"]=="3.5.3"
    assert provenance.json()["license"]=="GPL-3.0-or-later"
    if os.environ.get("GITHUB_ACTIONS")=="true":
        assert page.request.head(url+"licenses/srw-source.tar.gz").ok
        assert page.request.head(url+"vendor/webgazer/webgazer-3.5.3.tgz").ok
    assert page.request.get(url+"licenses/GPL-3.0.txt").ok
    expect(page.locator("#webgazerVideoFeed")).to_have_count(0)
    # Native keyboard fallback and explicit confirmation/cancel.
    page.get_by_role("button",name="Пить",exact=True).focus()
    page.keyboard.press("Enter")
    expect(page.get_by_role("heading",name="Я хочу пить")).to_be_visible()
    page.get_by_role("button",name="Отменить").click()
    expect(page.locator(".output strong")).to_have_text("—")
    page.get_by_role("button",name="Тренировка мышью").click()
    move_to(page,'[data-gaze-id="drink"]')
    page.clock.run_for(2600)
    expect(page.locator(".confirmation")).to_have_count(0)
    move_to(page,"[data-neutral]")
    page.clock.run_for(550)
    move_to(page,'[data-gaze-id="drink"]')
    page.clock.run_for(1700)
    expect(page.get_by_role("heading",name="Я хочу пить")).to_be_visible()
    move_to(page,'[data-gaze-id="confirm"]')
    page.clock.run_for(2400)
    expect(page.locator(".output strong")).to_have_text("—")
    move_to(page,"[data-neutral]")
    page.clock.run_for(550)
    move_to(page,'[data-gaze-id="confirm"]')
    page.clock.run_for(1700)
    expect(page.locator(".output strong")).to_have_text("Я хочу пить")
    page.keyboard.press("Escape")
    expect(page.locator(".indicator")).to_have_text("Ручной режим")
    # Calibrate with a mocked gaze predictor, but a real synthetic MediaStream.
    page.route("**/vendor/webgazer/webgazer.js",lambda route:route.fulfill(body=MOCK_SCRIPT,content_type="text/javascript"))
    start_log(page)
    page.get_by_role("button",name="Включить камеру").click()
    expect(page.get_by_role("button",name="Калибровка")).to_be_visible(timeout=15000)
    expect(page.locator(".camera-preview")).to_have_count(0)
    page.get_by_role("button",name="Показать камеру").click()
    expect(page.locator(".camera-preview video")).to_be_visible()
    assert page.evaluate("document.querySelector('.camera-preview video').srcObject.getVideoTracks()[0]===window.mockTrack")
    page.get_by_role("button",name="Скрыть камеру",exact=True).click()
    expect(page.locator(".camera-preview")).to_have_count(0)
    assert page.evaluate("mockTrack.readyState==='live'")
    page.get_by_role("button",name="Показать камеру").click()
    page.get_by_role("button",name="Калибровка").click()
    expect(page.locator(".calibration")).to_be_visible()
    expect(page.locator(".calibration .camera-preview video")).to_be_visible()
    assert page.locator(".shell > div").first.get_attribute("inert") is not None
    page.clock.run_for(1800)
    expect(page.locator(".calibration-debug")).to_contain_text("0/9")
    expect(page.locator(".cursor")).to_have_count(0)
    # A missing model estimate never produces a fake cursor or unlocks gaze.
    page.clock.run_for(25000)
    expect(page.locator(".status")).to_contain_text("0/9 измерений")
    expect(page.locator(".status")).to_contain_text("образцы 0/5")
    expect(page.get_by_role("button",name="Включить взгляд")).to_have_count(0)
    expect(page.get_by_role('button',name='Тренировка взглядом (без сообщений)')).to_have_count(0)
    page.get_by_role("button",name="Калибровка").click()
    page.clock.run_for(900)
    page.evaluate("window.mockFace=true")
    page.clock.run_for(1500)
    expect(page.locator(".calibration-debug")).to_contain_text("Образцы WebGazer: 5/5")
    expect(page.locator(".cursor")).to_have_count(0)
    for i in range(13):
        expect(page.locator(".calibration-caption")).to_contain_text(f"{i+1}/13")
        box=page.locator(".calibration-target").bounding_box()
        page.evaluate("p=>window.mockPoint(p)", {"x":box["x"]+box["width"]/2,"y":box["y"]+box["height"]/2})
        if i==0:
            page.clock.run_for(220)
            expect(page.locator(".cursor.raw-cursor")).to_be_visible()
            page.evaluate("window.mockPoint(null);window.mockFace=false")
            page.clock.run_for(500)
            expect(page.locator(".cursor")).to_have_count(0)
            page.evaluate("p=>window.mockPoint(p)", {"x":box["x"]+box["width"]/2,"y":box["y"]+box["height"]/2})
        for _ in range(35):
            page.clock.run_for(100)
            label=page.locator(".calibration-caption")
            if not label.count() or f"{i+1}/13" not in label.inner_text():break
    expect(page.get_by_role("button",name="Включить взгляд")).to_be_visible()
    assert page.evaluate("window.mockRecords")==45, page.evaluate("window.mockRecords")
    # Raw display toggle affects only the shown cursor; control remains filtered.
    toggle_debug(page,True)
    page.get_by_label("Показывать сырой курсор (не меняет фильтр выбора)").check()
    toggle_debug(page,False)
    page.evaluate("window.mockPoint({x:500,y:400})")
    page.clock.run_for(240)
    assert abs(float(page.locator(".cursor").evaluate("e=>parseFloat(e.style.left)"))-500)<1
    toggle_debug(page,True)
    page.get_by_label("Показывать сырой курсор (не меняет фильтр выбора)").uncheck()
    toggle_debug(page,False)
    page.get_by_role("button",name="Включить взгляд").click()
    page.evaluate("window.mockPoint({x:500,y:400})")
    page.clock.run_for(480)
    # Deliver exactly one outlier; the automatic interval could deliver two
    # during the assertion and legitimately interpret them as a sustained move.
    page.evaluate("window.mockAuto=false")
    for _ in range(3):
        page.clock.run_for(120)
        page.evaluate("window.mockEmit({x:500,y:400})")
    page.clock.run_for(120)
    page.evaluate("window.mockEmit({x:900,y:400})")
    assert float(page.locator(".cursor").evaluate("e=>parseFloat(e.style.left)"))<650
    page.evaluate("window.mockAuto=true;window.mockPoint(null)")
    page.clock.run_for(240)
    expect(page.locator(".cursor")).to_have_count(0)
    expect(page.locator(".indicator")).to_have_text("Взгляд активен")
    # Stop releases all media tracks, including stream owned by external tracker.
    page.keyboard.press("Escape")
    expect(page.locator(".indicator")).to_have_text("Ручной режим")
    assert page.evaluate("window.mockStopped && window.mockTrack.readyState==='ended'")
    expect(page.locator(".camera-preview")).to_have_count(0)
    expect(page.locator(".cursor")).to_have_count(0)
    page.get_by_role("combobox",name="Движок взгляда").select_option("webeyetrack")
    data=stop_download_log(page)
    events=data["events"]
    assert any(e["kind"]=="switch" and e["to"]=="webeyetrack" for e in events)
    assert any(e["kind"]=="sample" and e["raw"] is None for e in events)
    assert any(e["kind"]=="sample" and e["raw"]!=e["filtered"] and e["filtered"] is not None for e in events)
    assert len({e["index"] for e in events if e["kind"]=="validation"})==4
    assert {e["index"] for e in events if e["kind"]=="target"}==set(range(1,14))
    page.get_by_role("button",name="Удалить запись").click()
    expect(page.get_by_role("button",name="Скачать JSON")).to_be_disabled()
    assert not errors, errors
    assert not outside, outside
    context.close()

    narrow=browser.new_page(viewport={"width":390,"height":844})
    narrow.goto(url)
    expect(narrow.get_by_role("button",name="Пить",exact=True)).to_be_visible()
    for width in (390,320):
        narrow.set_viewport_size({"width":width,"height":844})
        for engine in ("webgazer","webeyetrack"):
            narrow.get_by_role("combobox",name="Движок взгляда").select_option(engine)
            assert narrow.evaluate("document.documentElement.scrollWidth <= innerWidth"), narrow.evaluate("({width:innerWidth,scrollWidth:document.documentElement.scrollWidth,overflow:[...document.querySelectorAll('body *')].filter(e=>e.getBoundingClientRect().right>innerWidth+1).map(e=>[e.tagName,e.className,e.getBoundingClientRect().right]).slice(0,8)})")
    narrow.get_by_role("button",name="Помощь",exact=True).click()
    expect(narrow.locator(".confirmation")).to_have_count(0)
    expect(narrow.locator(".output strong")).to_have_text("Мне нужна помощь")
    narrow.close()
    print("browser: keyboard, mouse dwell/latch/confirmation, synthetic camera calibration/stop, portrait layout passed")

def actual_local_tracker(browser,url):
    context=browser.new_context(viewport={"width":1280,"height":920},permissions=["camera"])
    page=context.new_page()
    errors=[]; outside=[]
    page.on("pageerror",lambda e: errors.append(str(e)))
    def route_local(route):
        if route.request.url.startswith((url,"blob:","data:")): route.continue_()
        else: outside.append(route.request.url); route.abort()
    page.route("**/*",route_local)
    page.goto(url)
    page.get_by_label("Расположение карточек").select_option("classic")
    page.get_by_role("combobox",name="Движок взгляда").select_option("webgazer")
    page.get_by_role("button",name="Включить камеру").click()
    expect(page.get_by_role("button",name="Калибровка")).to_be_visible(timeout=45000)
    page.evaluate("()=>window.actualTrack=document.getElementById('webgazerVideoFeed').srcObject.getVideoTracks()[0]")
    assert page.evaluate("window.actualTrack.readyState")=="live"
    page.get_by_role("button",name="Показать камеру").click()
    expect(page.locator(".camera-preview video")).to_be_visible()
    assert page.evaluate("document.querySelector('.camera-preview video').srcObject.getVideoTracks()[0]===window.actualTrack")
    expect(page.locator(".preview-heading")).to_contain_text("Видео работает",timeout=10000)
    page.get_by_role("button",name="Выключить камеру (Esc)").click()
    expect(page.locator(".indicator")).to_have_text("Ручной режим")
    assert page.evaluate("window.actualTrack.readyState")=="ended"
    assert not errors, errors
    assert not outside, outside
    context.close()
    print("actual WebGazer and local MediaPipe assets: synthetic camera started/stopped, no external requests")


EYE_WORKER_MOCK="\n// Test-only worker substitute; the production adapter still runs real getUserMedia,\n// frame scheduling, session reset and 9+4 gate. Actual model is tested separately.\n(() => {\n const NativeWorker=window.Worker;\n window.eyeWorkers=[]; window.binoEstimate=null; window.binoCommands=[]; window.eyeSpike=null; window.eyeSpikeUsed=0; window.eyePoint=null; window.eyeClosed=false; window.eyeDelay=20; window.delayEyeInit=false; window.failEyeInit=false;\n window.Worker=function(url,options){\n  if(!String(url).includes('WebEyeTrack.worker'))return new NativeWorker(url,options);\n  const self={terminated:false,onmessage:null,onerror:null,lastId:null,setup:false,binoEnabled:false,binoTargets:0,binoSeen:new Set(),\n    postMessage(m){\n      if(m.type==='init'){\n       if(!window.delayEyeInit)setTimeout(()=>self.onmessage?.({data:window.failEyeInit?{type:'error',phase:'wasm',code:'model-load'}:{type:'ready'}}),10);\n      }else if(m.type==='bino-reset'){self.binoEnabled=m.enabled;self.binoTargets=0;self.binoSeen.clear();window.binoCommands=[];}else if(m.type==='bino-train'){if(self.binoEnabled){window.binoCommands.push({index:m.index,count:m.ids.length,accepted:m.ids.every(id=>id===null||self.binoSeen.has(id))});self.binoTargets++;self.binoSeen.clear();}}else if(m.type==='eye-setup'){self.setup=true;}else if(m.type==='frame'){\n       self.lastId=m.id;const point=self.setup&&!window.eyeClosed?(window.eyeSpike??window.eyePoint):null;if(window.eyeSpike){window.eyeSpikeUsed++;window.eyeSpike=null;}const eyes={status:!self.setup?'waiting':window.eyeClosed?'closed':'open',count:self.setup?16:0,ready:self.setup,left:.16,right:.12,leftThreshold:.088,rightThreshold:.075,leftBlink:.1,rightBlink:window.eyeClosed?.8:.1};\n       if(self.binoEnabled&&point)self.binoSeen.add(m.id);const research=self.binoEnabled?{frameId:m.id,state:self.binoTargets===9?'ready':'collecting',estimate:self.binoTargets===9&&point?window.binoEstimate:null}:undefined;\n       setTimeout(()=>self.onmessage?.({data:{type:'point',id:m.id,point,eyes,research,signal:window.eyeClosed?'eyes-closed':'eye-setup'}}),window.eyeDelay);\n      }\n    },\n    terminate(){self.terminated=true;}\n  };\n  window.eyeWorkers.push(self);return self;\n };\n const getTime=Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype,'currentTime');\n Object.defineProperty(HTMLMediaElement.prototype,'currentTime',{\n  get(){return this.id==='webeyetrackVideoFeed'?Math.floor(performance.now()/90)/10:getTime.get.call(this)},\n  set(v){getTime.set.call(this,v)}\n });\n})();\n"

def set_eye_point(page, selector):
    box=page.locator(selector).bounding_box()
    width=page.evaluate("innerWidth"); height=page.evaluate("innerHeight")
    x=(box["x"]+box["width"]/2)/width
    y=(box["y"]+box["height"]/2)/height
    assert 0<=x<1 and 0<=y<1,(selector,box,width,height)
    if selector.startswith('[data-gaze-id'):
        assert page.evaluate("([sel,x,y])=>document.elementFromPoint(x,y)?.closest('[data-gaze-id]')===document.querySelector(sel)",[selector,x*width,y*height]),(selector,box)
    # Deliberately biased raw model: calibration must learn an affine transform.
    page.evaluate("p=>window.eyePoint=p", {"x":.18+.65*x+.08*y-.5,"y":.08+.05*x+.72*y-.5})

def run_webeye_mock(browser,url):
    context=browser.new_context(viewport={"width":1280,"height":920},permissions=["camera"])
    page=context.new_page()
    page.add_init_script(EYE_WORKER_MOCK)
    errors=[];outside=[]
    page.on("pageerror",lambda e: errors.append(str(e)))
    page.on("request",lambda req: outside.append(req.url) if not req.url.startswith((url,"blob:","data:")) else None)
    page.clock.install()
    page.goto(url)
    page.get_by_label("Расположение карточек").select_option("classic")
    select=page.get_by_role("combobox",name="Движок взгляда")
    expect(select).to_have_value("webeyetrack")
    page.get_by_label("Режим выбора").select_option("confirm")
    select.select_option("webeyetrack")
    # Switching while the model is still loading cancels the worker; a late ready
    # event cannot open a camera or re-enable a previous session.
    page.evaluate("window.delayEyeInit=true")
    page.get_by_role("button",name="Включить камеру").click()
    page.clock.run_for(100)
    select.select_option("webgazer")
    page.clock.run_for(100)
    assert page.evaluate("eyeWorkers[0].terminated")
    page.evaluate("eyeWorkers[0].onmessage?.({data:{type:'ready'}})")
    expect(page.locator("#webeyetrackVideoFeed")).to_have_count(0)
    expect(page.locator(".indicator")).to_have_text("Ручной режим")
    select.select_option("webeyetrack")
    page.evaluate("window.delayEyeInit=false;window.failEyeInit=true")
    page.get_by_role("button",name="Включить камеру").click()
    page.clock.run_for(200)
    expect(page.locator(".indicator")).to_have_text("Ручной режим")
    assert page.evaluate("eyeWorkers[1].terminated")
    expect(page.locator(".startup-status")).to_contain_text("MediaPipe/WASM")
    expect(page.locator(".startup-status")).to_contain_text("model-load")
    page.evaluate("window.failEyeInit=false")
    page.get_by_role("button",name="Включить камеру").click()
    page.clock.run_for(300)
    expect(page.get_by_role("button",name="Калибровка")).to_be_visible(timeout=15000)
    page.evaluate("window.eyeTrack=document.getElementById('webeyetrackVideoFeed').srcObject.getVideoTracks()[0]")
    expect(page.get_by_role("button",name="Включить взгляд")).to_have_count(0)
    page.get_by_role("button",name="Показать камеру").click()
    expect(page.locator(".camera-preview video")).to_be_visible()
    assert page.evaluate("document.querySelector('.camera-preview video').srcObject.getVideoTracks()[0]===eyeTrack")
    expect(page.get_by_role("button",name="Калибровка")).to_be_disabled()
    page.get_by_role("button",name="Настроить открытие глаз").click()
    page.clock.run_for(300)
    expect(page.get_by_role("button",name="Калибровка")).to_be_enabled()
    # Real session rejects delayed worker coordinate as input, but renders a
    # distinct diagnostic-only ring in setup and calibration.
    page.evaluate("window.eyeDelay=1200;window.eyePoint={x:0,y:0}")
    page.clock.run_for(1500)
    expect(page.locator(".diagnostic-cursor")).to_be_visible()
    expect(page.locator(".visual-offscreen")).to_contain_text("Устаревшая оценка")
    expect(page.locator(".cursor:not(.diagnostic-cursor)")).to_have_count(0)
    page.evaluate("window.dispatchEvent(new Event('blur'))")
    expect(page.locator(".diagnostic-cursor")).to_have_count(0)
    page.clock.run_for(1500)
    expect(page.locator(".diagnostic-cursor")).to_have_count(0)
    page.evaluate("window.dispatchEvent(new Event('focus'))")
    page.clock.run_for(1400)
    expect(page.locator(".diagnostic-cursor")).to_be_visible()
    page.get_by_role("button",name="Калибровка").click()
    expect(page.locator(".calibration .camera-preview video")).to_be_visible()
    set_eye_point(page,".calibration-target")
    page.clock.run_for(3800)
    expect(page.locator(".calibration-caption")).to_contain_text("1/13")
    expect(page.locator(".diagnostic-cursor")).to_be_visible()
    assert page.locator(".calibration-debug progress").get_attribute("value")=="0"
    expect(page.locator(".target-halo")).to_have_attribute("data-progress","0")
    page.evaluate("window.eyeDelay=20")
    page.clock.run_for(1300)
    expect(page.locator(".cursor.raw-cursor")).to_be_visible()
    expect(page.locator(".diagnostic-cursor")).to_have_count(0)
    page.get_by_role("button",name="Начать заново").click()
    for i in range(13):
        expect(page.locator(".calibration-caption")).to_contain_text(f"{i+1}/13")
        set_eye_point(page,".calibration-target")
        for _ in range(30):
            page.clock.run_for(100)
            label=page.locator(".calibration-caption")
            if not label.count() or f"{i+1}/13" not in label.inner_text():break
    expect(page.get_by_role("button",name="Включить взгляд")).to_be_visible()
    expect(page.locator(".accuracy")).to_contain_text("WebEyeTrack: Проверка 4/4")
    # Actual session's mapped coordinate goes through the same filter as
    # WebGazer. Exactly one injected synthetic outlier must be suppressed.
    start_log(page)
    page.evaluate("window.eyePoint={x:.045,y:-.035}")
    page.clock.run_for(500)
    expect(page.locator(".cursor.raw-cursor")).to_be_visible()
    page.evaluate("window.eyeSpike={x:.305,y:-.015}")
    page.clock.run_for(180)
    assert page.evaluate("eyeSpikeUsed")==1
    assert float(page.locator(".cursor").evaluate("e=>parseFloat(e.style.left)"))<700
    data=stop_download_log(page)
    spikes=[e for e in data["events"] if e["kind"]=="sample" and e["raw"] and e["raw"]["x"]>.85]
    assert len(spikes)==1 and spikes[0]["filtered"]["x"]<.58,spikes
    page.get_by_label("Сглаживание взгляда").select_option("off")
    toggle_debug(page,False)
    page.evaluate("window.eyePoint={x:.305,y:-.015}")
    page.clock.run_for(300)
    assert float(page.locator(".cursor").evaluate("e=>parseFloat(e.style.left)"))>1050
    toggle_debug(page,True)
    page.get_by_label("Сглаживание взгляда").select_option("balanced")
    toggle_debug(page,False)
    page.get_by_role("button",name="Включить взгляд").click()
    expect(page.locator(".camera-preview")).to_have_count(0)
    set_eye_point(page,"[data-neutral]")
    page.clock.run_for(600)
    set_eye_point(page,'[data-gaze-id="drink"]')
    page.evaluate("window.eyeDelay=1200")
    page.clock.run_for(3600)
    expect(page.locator(".confirmation")).to_have_count(0)
    expect(page.locator(".diagnostic-cursor")).to_be_visible()
    page.evaluate("window.eyeDelay=20;window.eyePoint={x:1.5,y:0}")
    page.clock.run_for(1500)
    expect(page.locator(".visual-offscreen")).to_contain_text("справа")
    expect(page.locator(".diagnostic-cursor")).to_have_count(0)
    expect(page.locator(".cursor")).to_have_count(0)
    page.evaluate('window.eyeClosed=true')
    page.clock.run_for(2000)
    expect(page.locator('.confirmation')).to_have_count(0)
    page.evaluate('window.eyeClosed=false')
    set_eye_point(page,"[data-neutral]")
    page.clock.run_for(600)
    set_eye_point(page,'[data-gaze-id="drink"]')
    page.clock.run_for(2100)
    expect(page.get_by_role("heading",name="Я хочу пить")).to_be_visible()
    # Explicit mode change cancels pending confirmation and pauses real gaze.
    page.get_by_label("Режим выбора").select_option("direct")
    expect(page.locator(".confirmation")).to_have_count(0)
    expect(page.locator(".indicator")).to_have_text("Камера / настройка")
    expect(page.locator(".output strong")).to_have_text("—")
    page.get_by_role("button",name="Включить взгляд").click()
    set_eye_point(page,'[data-gaze-id="drink"]')
    page.clock.run_for(2300)
    expect(page.locator(".output strong")).to_have_text("—") # still locked
    set_eye_point(page,"[data-neutral]")
    page.clock.run_for(700)
    set_eye_point(page,'[data-gaze-id="drink"]')
    page.evaluate("window.eyeDelay=1200")
    page.clock.run_for(3500)
    expect(page.locator(".output strong")).to_have_text("—")
    page.evaluate("window.eyeDelay=20;window.eyeClosed=true")
    page.clock.run_for(1800)
    expect(page.locator(".output strong")).to_have_text("—")
    page.evaluate("window.eyeClosed=false;window.eyePoint={x:1.5,y:0}")
    page.clock.run_for(1800)
    expect(page.locator(".output strong")).to_have_text("—")
    set_eye_point(page,"[data-neutral]")
    page.clock.run_for(700)
    set_eye_point(page,'[data-gaze-id="drink"]')
    page.clock.run_for(2300)
    expect(page.locator(".output strong")).to_have_text("Я хочу пить")
    expect(page.locator(".confirmation")).to_have_count(0)
    # No new selection without neutral rearm, even looking at another card.
    set_eye_point(page,'[data-gaze-id="eat"]')
    page.clock.run_for(2400)
    expect(page.locator(".output strong")).to_have_text("Я хочу пить")
    set_eye_point(page,"[data-neutral]")
    page.clock.run_for(700)
    set_eye_point(page,'[data-gaze-id="eat"]')
    page.clock.run_for(2300)
    expect(page.locator(".output strong")).to_have_text("Я хочу есть")
    set_eye_point(page,"[data-neutral]")
    page.clock.run_for(700)
    set_eye_point(page,'[data-gaze-id="pause"]')
    page.clock.run_for(2300)
    expect(page.locator(".indicator")).to_have_text("Камера / настройка")
    expect(page.locator(".output strong")).to_have_text("Я хочу есть")
    page.get_by_role("button",name="Включить взгляд").click()
    page.evaluate("window.dispatchEvent(new Event('blur'))")
    expect(page.locator(".indicator")).to_have_text("Камера / настройка")
    page.clock.run_for(2300)
    expect(page.locator(".output strong")).to_have_text("Я хочу есть")
    page.evaluate("window.dispatchEvent(new Event('focus'))")
    select.select_option("webgazer")
    assert page.evaluate("eyeTrack.readyState==='ended' && eyeWorkers[2].terminated")
    page.evaluate("eyeWorkers[2].onmessage?.({data:{type:'point',id:eyeWorkers[2].lastId,point:{x:0,y:0}}})")
    page.clock.run_for(2500)
    expect(page.locator(".confirmation")).to_have_count(0)
    expect(page.locator(".accuracy")).to_have_count(0)
    expect(page.locator(".camera-preview")).to_have_count(0)
    expect(page.locator(".cursor")).to_have_count(0)
    expect(page.get_by_role("button",name="Включить взгляд")).to_have_count(0)
    expect(page.locator(".output strong")).to_have_text("Я хочу есть")
    expect(page.locator(".indicator")).to_have_text("Ручной режим")
    assert not errors, errors
    assert not outside, outside
    context.close()
    print("WebEyeTrack mock: delayed init cancellation, fresh calibration, affine validation, dwell, stop/late callback passed")

def run_precise(browser,url,engine):
    context=browser.new_context(viewport={"width":1280,"height":920},permissions=["camera"])
    page=context.new_page()
    errors=[];outside=[]
    page.on("pageerror",lambda e: errors.append(str(e)))
    page.on("request",lambda req: outside.append(req.url) if not req.url.startswith((url,"blob:","data:")) else None)
    if engine=="webeyetrack":page.add_init_script(EYE_WORKER_MOCK)
    else:page.route("**/vendor/webgazer/webgazer.js",lambda route:route.fulfill(body=MOCK_SCRIPT,content_type="text/javascript"))
    page.clock.install()
    page.goto(url)
    page.get_by_label("Расположение карточек").select_option("classic")
    select=page.get_by_role("combobox",name="Движок взгляда")
    select.select_option(engine)
    start_log(page)
    page.get_by_role("button",name="Включить камеру").click()
    expect(page.get_by_role("button",name="Калибровка")).to_be_visible(timeout=15000)
    if engine=="webeyetrack":
        page.get_by_role("button",name="Настроить открытие глаз").click()
        page.clock.run_for(300)
    profile=page.get_by_label("Режим калибровки")
    expect(profile).to_have_value("quick")
    profile.select_option("precise")
    page.get_by_role("button",name="Калибровка").click()
    expect(page.locator(".calibration-caption")).to_contain_text("точная")
    expect(page.locator(".calibration-caption")).to_contain_text("не на курсор")
    expect(page.locator(".calibration-debug progress")).to_have_attribute("max","16")
    expect(page.locator(".target-halo")).to_be_visible()
    if engine=="webeyetrack":
        # A visibly unstable raw series retries collection rather than accepting
        # a target or learning a biased correction. Only synthetic coordinates.
        page.clock.run_for(1600)
        for n in range(24):
            page.evaluate("p=>window.eyePoint=p",{"x":-.25 if n%2 else .35,"y":0})
            page.clock.run_for(130)
            if n==5:
                expect(page.locator(".target-halo")).to_have_attribute("data-phase","collecting")
                assert 0<int(page.locator(".target-halo").get_attribute("data-progress"))<100
        expect(page.locator(".quality-warn")).to_contain_text("повтор сбора")
        expect(page.locator(".calibration-caption")).to_contain_text("1/13")
    for i in range(13):
        expect(page.locator(".calibration-caption")).to_contain_text(f"{i+1}/13")
        if i==9:expect(page.locator(".calibration-caption")).to_contain_text("не обучают модель")
        if engine=="webeyetrack":set_eye_point(page,".calibration-target")
        else:
            box=page.locator(".calibration-target").bounding_box()
            # First validation deliberately wrong; strict independent gate must fail.
            page.evaluate("p=>window.mockPoint(p)",{"x":box["x"]+box["width"]/2+(200 if i==9 else 0),"y":box["y"]+box["height"]/2})
        for _ in range(70):
            page.clock.run_for(120)
            label=page.locator(".calibration-caption")
            if not label.count() or f"{i+1}/13" not in label.inner_text():break
    if engine=="webeyetrack":
        expect(page.locator(".accuracy")).to_contain_text("Проверка 4/4")
        expect(page.get_by_role("button",name="Включить взгляд")).to_be_visible()
    else:
        expect(page.locator(".accuracy")).to_contain_text("Проверка 3/4")
        expect(page.get_by_role("button",name="Включить взгляд")).to_have_count(0)
        assert page.evaluate("mockRecords")==45
    data=stop_download_log(page);events=data["events"]
    assert any(e["kind"]=="settings" and e.get("calibrationProfile")=="precise" for e in events)
    accepted=[e for e in events if e["kind"]=="target-quality" and e["accepted"]]
    assert len(accepted)==13 and all(e["count"]>=16 for e in accepted),accepted
    assert len([e for e in events if e["kind"]=="validation"])==4
    if engine=="webeyetrack":assert any(e["kind"]=="target-quality" and not e["accepted"] for e in events)
    page.keyboard.press("Escape")
    expect(page.locator(".indicator")).to_have_text("Ручной режим")
    assert not errors,errors
    assert not outside,outside
    context.close()
    print("Precise synthetic calibration:",engine,"verified, unchanged gate")

def run_binocular_mock(browser,url):
    context=browser.new_context(viewport={"width":1280,"height":920},permissions=["camera"])
    page=context.new_page()
    page.add_init_script(EYE_WORKER_MOCK)
    errors=[];outside=[]
    page.on("pageerror",lambda e: errors.append(str(e)))
    page.on("request",lambda req: outside.append(req.url) if not req.url.startswith((url,"blob:","data:")) else None)
    page.clock.install()
    page.goto(url)
    page.get_by_label("Расположение карточек").select_option("classic")
    select=page.get_by_role("combobox",name="Движок взгляда")
    select.select_option("webeyetrack")
    start_log(page)
    page.get_by_role("button",name="Включить камеру").click()
    expect(page.get_by_role("button",name="Калибровка")).to_be_visible(timeout=15000)
    page.get_by_role("button",name="Настроить открытие глаз").click()
    page.clock.run_for(300)
    experiment=page.get_by_label("Эксперимент: два глаза (только диагностика)")
    expect(experiment).not_to_be_checked()
    experiment.check()
    assert not page.evaluate("eyeWorkers[0].binoEnabled") # opt-in alone does not collect
    page.get_by_label("Показать оценки Л / П / Σ").check()
    page.get_by_role("button",name="Калибровка").click()
    page.clock.run_for(200)
    assert page.evaluate("eyeWorkers[0].binoEnabled")
    page.evaluate("window.dispatchEvent(new Event('blur'))")
    expect(page.locator(".calibration")).to_have_count(0)
    assert not page.evaluate("eyeWorkers[0].binoEnabled")
    page.evaluate("window.dispatchEvent(new Event('focus'))")
    page.get_by_role("button",name="Калибровка").click()
    for i in range(13):
        expect(page.locator(".calibration-caption")).to_contain_text(f"{i+1}/13")
        box=page.locator(".calibration-target").bounding_box()
        x=(box["x"]+box["width"]/2)/1280;y=(box["y"]+box["height"]/2)/920
        # Both experimental estimators are perfect in this synthetic fixture;
        # baseline intentionally fails one independent verification point.
        bx=x+(200/1280 if i==9 else 0)
        page.evaluate("p=>{window.eyePoint=p.raw;window.binoEstimate=p.est}",{"raw":{"x":.18+.65*bx+.08*y-.5,"y":.08+.05*bx+.72*y-.5},"est":{"left":{"x":x,"y":y},"right":{"x":x,"y":y},"fused":{"x":x,"y":y}}})
        if i==0:expect(page.locator(".research-cursor")).to_have_count(0)
        if i==9:
            page.clock.run_for(200)
            expect(page.locator(".research-cursor")).to_have_count(4)
        for _ in range(38):
            page.clock.run_for(100)
            label=page.locator(".calibration-caption")
            if not label.count() or f"{i+1}/13" not in label.inner_text():break
    expect(page.locator(".accuracy")).to_contain_text("Проверка 3/4")
    expect(page.locator("[data-method=fused]")).to_contain_text("4/4")
    expect(page.locator("[data-method=hybrid]")).to_contain_text("CNN + движение глаз")
    expect(page.get_by_role("button",name="Включить взгляд")).to_have_count(0)
    commands=page.evaluate("window.binoCommands")
    assert len(commands)==9 and all(c["index"]==i and c["count"]>=9 and c["accepted"] for i,c in enumerate(commands)),commands
    page.evaluate("window.eyeDelay=1200")
    page.clock.run_for(1600)
    expect(page.locator(".research-cursor")).to_have_count(0)
    expect(page.locator(".diagnostic-cursor")).to_be_visible()
    page.evaluate("window.eyeDelay=20;window.eyeClosed=true")
    page.clock.run_for(1500)
    expect(page.locator(".research-cursor")).to_have_count(0)
    page.evaluate("window.eyeClosed=false;window.eyeDelay=20")
    page.get_by_label("Режим выбора").select_option("direct")
    expect(page.get_by_role("button",name="Включить взгляд")).to_have_count(0)
    # Even explicitly enabled local speech must never be reached by practice.
    page.evaluate("()=>{window.practiceSpeechCalls=0;window.practiceSpeechChecks=0;speechSynthesis.speak=()=>{window.practiceSpeechCalls++};speechSynthesis.getVoices=()=>{window.practiceSpeechChecks++;return []};}")
    page.get_by_label("Озвучивать выбранную фразу локально").check()
    page.get_by_role("button",name="Тренировка взглядом (без сообщений)").click()
    expect(page.locator(".indicator")).to_have_text("Тренировка взгляда")
    expect(page.locator(".practice-banner")).to_be_visible()
    expect(page.locator(".output")).to_have_count(0)
    expect(page.locator('[data-gaze-id="drink"]')).to_have_count(0)
    # Mouse clicking a practice dummy doesn't masquerade as gaze success.
    page.get_by_role("button",name="Цель 1").click()
    expect(page.locator("[data-practice-count]")).to_have_text("0")
    set_eye_point(page,'[data-gaze-id="practice-1"]')
    page.clock.run_for(2300)
    expect(page.locator("[data-practice-count]")).to_have_text("0")
    set_eye_point(page,"[data-neutral]")
    page.clock.run_for(700)
    set_eye_point(page,'[data-gaze-id="practice-1"]')
    page.clock.run_for(2300)
    expect(page.locator("[data-practice-count]")).to_have_text("1")
    set_eye_point(page,'[data-gaze-id="practice-2"]')
    page.clock.run_for(2300)
    expect(page.locator("[data-practice-count]")).to_have_text("1")
    set_eye_point(page,"[data-neutral]")
    page.clock.run_for(700)
    set_eye_point(page,'[data-gaze-id="practice-2"]')
    page.evaluate("window.eyeDelay=1200")
    page.clock.run_for(3500)
    expect(page.locator("[data-practice-count]")).to_have_text("1")
    page.evaluate("window.eyeDelay=20;window.eyeClosed=true")
    page.clock.run_for(1800)
    expect(page.locator("[data-practice-count]")).to_have_text("1")
    page.evaluate("window.eyeClosed=false;window.eyePoint={x:1.5,y:0}")
    page.clock.run_for(1800)
    expect(page.locator("[data-practice-count]")).to_have_text("1")
    set_eye_point(page,"[data-neutral]")
    page.clock.run_for(700)
    set_eye_point(page,'[data-gaze-id="practice-2"]')
    page.clock.run_for(2300)
    expect(page.locator("[data-practice-count]")).to_have_text("2")
    page.evaluate("window.dispatchEvent(new Event('blur'))")
    expect(page.locator(".practice-banner")).to_have_count(0)
    expect(page.locator(".output strong")).to_have_text("—")
    expect(page.get_by_role("button",name="Включить взгляд")).to_have_count(0)
    page.evaluate("window.dispatchEvent(new Event('focus'))")
    page.get_by_role("button",name="Тренировка взглядом (без сообщений)").click()
    expect(page.locator("[data-practice-count]")).to_have_text("0")
    set_eye_point(page,"[data-neutral]")
    page.clock.run_for(700)
    set_eye_point(page,'[data-gaze-id="pause"]')
    page.clock.run_for(2300)
    expect(page.locator(".practice-banner")).to_have_count(0)
    expect(page.locator(".output strong")).to_have_text("—")
    assert page.evaluate("[practiceSpeechCalls,practiceSpeechChecks]")==[0,0],page.evaluate("[practiceSpeechCalls,practiceSpeechChecks]")
    data=stop_download_log(page);events=data["events"]
    assert any(e["kind"]=="calibration-frame" and e["collected"] and e["frameId"] is not None for e in events)
    assert any(e["mode"]=="gaze-practice" for e in events)
    assert not any('"practice-'+str(i)+'"' in json.dumps(data) for i in range(1,8))
    assert not any(e.get("card") or e.get("practiceLast") or e.get("phrase") for e in events)
    comparison=[e["comparison"] for e in events if e["kind"]=="research-validation"]
    assert len(comparison)==4 and all(c["fused"]["pass"] and c["fused"]["count"]==c["baseline"]["count"] for c in comparison)
    assert sum(c["baseline"]["pass"] for c in comparison)==3
    research=[e["research"] for e in events if e["kind"]=="sample" and "research" in e]
    assert research and all(set(r)<=set(("state","estimate","leftWeight","disagreementLimit")) for r in research)
    assert any(r["estimate"] and r["estimate"]["fused"] for r in research)
    assert not any("research" in e and e["signal"]=="stale" for e in events if e["kind"]=="sample")
    select.select_option("webgazer")
    expect(page.locator(".research-cursor")).to_have_count(0)
    expect(page.locator("[data-method=fused]")).to_have_count(0)
    expect(page.get_by_role("button",name="Включить взгляд")).to_have_count(0)
    expect(page.get_by_role("button",name="Тренировка взглядом (без сообщений)")).to_have_count(0)
    assert not errors,errors
    assert not outside,outside
    context.close()
    print("Binocular research: exact accepted training IDs, paired held-out results, stale/closed cleared, baseline gate unchanged")

def actual_webeye_tracker(browser,url,force_cpu=False):
    context=browser.new_context(viewport={"width":1280,"height":920},permissions=["camera"])
    page=context.new_page()
    errors=[];outside=[];loaded=[]
    page.on("pageerror",lambda e: errors.append(str(e)))
    page.on("request",lambda r: loaded.append(r.url))
    def route_local(route):
        if force_cpu and "vendor/webeyetrack/tfjs-wasm/" in route.request.url: route.abort()
        elif route.request.url.startswith((url,"blob:","data:")): route.continue_()
        else: outside.append(route.request.url); route.abort()
    page.route("**/*",route_local)
    page.goto(url)
    page.get_by_label("Расположение карточек").select_option("classic")
    start_log(page)
    select=page.get_by_role("combobox",name="Движок взгляда")
    select.select_option("webeyetrack")
    page.get_by_role("button",name="Включить камеру").click()
    expect(page.get_by_role("button",name="Калибровка")).to_be_visible(timeout=70000)
    expect(page.locator('[data-provider]')).to_have_attribute('data-provider','cpu' if force_cpu else 'wasm')
    page.evaluate("window.actualEyeTrack=document.getElementById('webeyetrackVideoFeed').srcObject.getVideoTracks()[0]")
    assert page.evaluate("actualEyeTrack.readyState")== "live"
    page.get_by_role("button",name="Показать камеру").click()
    expect(page.locator(".camera-preview video")).to_be_visible()
    assert page.evaluate("document.querySelector('.camera-preview video').srcObject.getVideoTracks()[0]===actualEyeTrack")
    expect(page.locator(".preview-heading")).to_contain_text("Видео работает",timeout=10000)
    expect(page.get_by_role('button',name='Калибровка')).to_be_disabled()
    if not force_cpu:
        page.get_by_label("Эксперимент: два глаза (только диагностика)").check()
        page.get_by_label("Показать оценки Л / П / Σ").check()
        expect(page.locator(".research-cursor")).to_have_count(0)
    page.get_by_role('button',name='Настроить открытие глаз').click()
    expect(page.get_by_role('button',name='Калибровка')).to_be_disabled()
    # Actual model has completed its zero-input warmup; synthetic stream does not
    # provide a known human gaze, so never claim calibration accuracy.
    page.wait_for_timeout(600)
    expect(page.locator('.research-cursor')).to_have_count(0)
    for name in ("model/model.json","model/group1-shard1of1.bin","face_landmarker.task"):
        assert any(r.endswith("vendor/webeyetrack/"+name) for r in loaded), loaded
    assert any("vendor/webeyetrack/wasm/" in r and r.endswith(".wasm") for r in loaded)
    assert any("vendor/webeyetrack/tfjs-wasm/" in r and r.endswith(".wasm") for r in loaded)
    select.select_option("webgazer")
    assert page.evaluate("actualEyeTrack.readyState")== "ended"
    expect(page.locator("#webeyetrackVideoFeed")).to_have_count(0)
    expect(page.get_by_role("button",name="Включить взгляд")).to_have_count(0)
    # Start baseline in the same page after switching; verify independent stream.
    page.get_by_role("button",name="Включить камеру").click()
    expect(page.get_by_role("button",name="Калибровка")).to_be_visible(timeout=45000)
    page.evaluate("window.baselineTrack=document.getElementById('webgazerVideoFeed').srcObject.getVideoTracks()[0]")
    select.select_option("webeyetrack")
    assert page.evaluate("baselineTrack.readyState")== "ended"
    expect(page.get_by_role("button",name="Включить взгляд")).to_have_count(0)
    data=stop_download_log(page)
    phases={e["phase"] for e in data["events"] if e["kind"]=="state" and e["engine"]=="webeyetrack" and "phase" in e}
    assert {"worker","backend","wasm","cnn","warmup","camera-permission","video","ready"}.issubset(phases),phases
    assert any(e["kind"]=="sample" and e["engine"]=="webeyetrack" and "latencyMs" in e for e in data["events"])
    info=next(e["provider"] for e in data["events"] if e["kind"]=="provider")
    assert info["backend"]==("cpu" if force_cpu else "wasm"),info
    assert info["fallback"]==("wasm-init" if force_cpu else None),info
    print("actual synthetic model provider:",info)
    assert not errors, errors
    assert not outside, outside
    context.close()
    print("Actual WebEyeTrack CNN/MediaPipe + WebGazer synthetic camera startup, local assets, switch/stop passed")


def run_cancelled_permission(browser,url):
    context=browser.new_context(viewport={"width":1280,"height":920},permissions=["camera"])
    page=context.new_page()
    page.add_init_script(EYE_WORKER_MOCK)
    page.add_init_script('''(() => {
      const original=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      window.pendingRequests=[];
      navigator.mediaDevices.getUserMedia=constraints=>new Promise((resolve,reject)=>{
        window.pendingRequests.push(async()=>{try{const stream=await original(constraints);window.lateTrack=stream.getVideoTracks()[0];resolve(stream);}catch(e){reject(e);}});
      });
    })()''')
    page.goto(url)
    page.get_by_role("button",name="Включить камеру").click()
    page.wait_for_function("window.pendingRequests?.length===1")
    page.get_by_role("button",name="Выключить камеру (Esc)").click()
    expect(page.get_by_role("button",name="Включить камеру")).to_be_enabled()
    page.get_by_role("button",name="Включить камеру").click()
    page.wait_for_function("window.pendingRequests?.length===2")
    page.evaluate("()=>pendingRequests[0]()")
    page.wait_for_function("window.lateTrack?.readyState==='ended'")
    expect(page.locator("#webeyetrackVideoFeed")).to_have_count(0)
    # Finishing the first promise cannot clear the second start or its ownership.
    expect(page.locator(".startup-status")).to_contain_text("Ожидание доступа")
    page.evaluate("()=>pendingRequests[1]()")
    expect(page.get_by_role("button",name="Калибровка")).to_be_visible(timeout=15000)
    assert page.evaluate("lateTrack.readyState==='live'")
    page.evaluate("lateTrack.dispatchEvent(new Event('ended'))")
    expect(page.locator(".indicator")).to_have_text("Ручной режим")
    assert page.evaluate("lateTrack.readyState==='ended'")
    context.close()
    print("cancelled permission / late stream / new session ownership / ended track passed")


def run_central(browser,url,practice=False):
    width,height=(390,844) if practice else (1280,920)
    context=browser.new_context(viewport={"width":width,"height":height},permissions=["camera"])
    page=context.new_page()
    page.add_init_script(EYE_WORKER_MOCK)
    page.clock.install()
    page.goto(url)
    expect(page.get_by_label("Расположение карточек")).to_have_value("central")
    expect(page.get_by_label("Режим выбора")).to_have_value("direct")
    page.get_by_role("button",name="Включить камеру").click()
    expect(page.get_by_role("button",name="Настроить открытие глаз")).to_be_visible(timeout=15000)
    page.get_by_role("button",name="Настроить открытие глаз").click()
    page.clock.run_for(300)
    page.get_by_role("button",name="Калибровка").click()
    for i in range(13):
        expect(page.locator(".calibration-caption")).to_contain_text(f"{i+1}/13")
        set_eye_point(page,".calibration-target")
        if practice and i==9:
            # One independent target has a large error; still no real output.
            page.evaluate("window.eyePoint={x:.18+.65*.7+.08*.33-.5,y:.08+.05*.7+.72*.33-.5}")
        for _ in range(40):
            page.clock.run_for(100)
            label=page.locator(".calibration-caption")
            if not label.count() or f"{i+1}/13" not in label.inner_text():break
    expect(page.locator(".accuracy")).to_contain_text("Проверка "+("3/4" if practice else "4/4"))
    if practice:
        expect(page.get_by_role("button",name="Включить взгляд")).to_have_count(0)
        page.get_by_role("button",name="Тренировка взглядом (без сообщений)").click()
    else:page.get_by_role("button",name="Включить взгляд").click()
    expect(page.locator(".central-arena")).to_be_visible()
    for i in range(4):
        box=page.locator(".central-slot.slot-"+str(i)).bounding_box()
        x=(box["x"]+box["width"]/2)/width;y=(box["y"]+box["height"]/2)/height
        assert abs(x-[.25,.75,.25,.75][i])<.01 and abs(y-[.33,.33,.70,.70][i])<.01
        assert box["x"]>0 and box["y"]>0 and box["x"]+box["width"]<width and box["y"]+box["height"]<height
    first="practice-1" if practice else "drink"
    set_eye_point(page,f'[data-gaze-id="{first}"]')
    page.clock.run_for(2300)
    if practice:expect(page.locator("[data-practice-count]")).to_have_text("0")
    else:expect(page.locator(".central-message strong")).to_have_text("—")
    set_eye_point(page,"[data-neutral]");page.clock.run_for(800)
    set_eye_point(page,f'[data-gaze-id="{first}"]');page.clock.run_for(2300)
    if practice:expect(page.locator("[data-practice-count]")).to_have_text("1")
    else:expect(page.locator(".central-message strong")).to_have_text("Я хочу пить")
    # Navigation uses exactly the same latch; remaining on More cannot advance twice.
    set_eye_point(page,"[data-neutral]");page.clock.run_for(800)
    set_eye_point(page,'[data-gaze-id="more"]');page.clock.run_for(2300)
    expect(page.locator(".central-header")).to_contain_text("Группа 2/4")
    page.clock.run_for(2500)
    expect(page.locator(".central-header")).to_contain_text("Группа 2/4")
    if practice:
        expect(page.locator("[data-practice-count]")).to_have_text("1")
        expect(page.locator(".central-message")).to_contain_text("без сообщений и озвучивания")
    else:expect(page.locator(".central-message strong")).to_have_text("Я хочу пить")
    for group in (3,4,1):
        set_eye_point(page,"[data-neutral]");page.clock.run_for(800)
        set_eye_point(page,'[data-gaze-id="more"]');page.clock.run_for(2300)
        expect(page.locator(".central-header")).to_contain_text(f"Группа {group}/4")
    set_eye_point(page,"[data-neutral]");page.clock.run_for(800)
    set_eye_point(page,'[data-gaze-id="pause"]');page.clock.run_for(2300)
    expect(page.locator(".central-arena")).to_have_count(0)
    expect(page.locator(".indicator")).to_have_text("Камера / настройка")
    page.keyboard.press("Escape")
    expect(page.locator(".indicator")).to_have_text("Ручной режим")
    context.close()
    print("central 2x2",width,height,"isolated practice" if practice else "direct selection","group navigation / latch / pause passed")

if __name__=="__main__":
    with sync_playwright() as pw:
        options={"args":["--no-sandbox","--disable-dev-shm-usage","--use-fake-device-for-media-stream","--use-fake-ui-for-media-stream","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"]}
        if os.environ.get("CHROMIUM_EXECUTABLE"): options["executable_path"]=os.environ["CHROMIUM_EXECUTABLE"]
        browser=pw.chromium.launch(**options)
        try:
            for prefix in ("/", "/srw/"):
                handler=functools.partial(Quiet,directory=str(DIST),subpath=prefix)
                with http.server.ThreadingHTTPServer(("127.0.0.1",0),handler) as server:
                    threading.Thread(target=server.serve_forever,daemon=True).start()
                    url=f"http://127.0.0.1:{server.server_port}{prefix}"
                    try:
                        run_central(browser,url)
                        run_central(browser,url,practice=True)
                        run_cancelled_permission(browser,url)
                        run(browser,url)
                        actual_local_tracker(browser,url)
                        run_webeye_mock(browser,url)
                        actual_webeye_tracker(browser,url)
                        if prefix=='/srw/':actual_webeye_tracker(browser,url,force_cpu=True)
                        run_precise(browser,url,'webgazer')
                        run_precise(browser,url,'webeyetrack')
                        run_binocular_mock(browser,url)
                        print(f"deployment prefix {prefix}: passed")
                    finally:
                        server.shutdown()
        finally:
            browser.close()
