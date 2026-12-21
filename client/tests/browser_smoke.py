"""Production build smoke. Mocked gaze exercises timing, not human eye accuracy."""
import functools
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
 window.mockPoint=p=>point=p;
 window.mockRecords=0;
 window.mockStopped=false;
 const t={
 params:{},
 saveDataAcrossSessions(){return t}, applyKalmanFilter(){return t},
 getRegression(){return [{init(){}}]},
 setGazeListener(f){listener=f;return t}, clearGazeListener(){listener=()=>{};return t},
 removeMouseEventListeners(){return t}, recordScreenPosition(){window.mockRecords++;return t},
 async begin(){
  const stream=await navigator.mediaDevices.getUserMedia({video:true,audio:false});
  video=document.createElement('video');video.id='webgazerVideoFeed';video.srcObject=stream;
  window.mockTrack=stream.getVideoTracks()[0];document.body.append(video);
  timer=setInterval(()=>listener(point),120);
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

def run(browser, url):
    context=browser.new_context(viewport={"width":1280,"height":920},permissions=["camera"])
    page=context.new_page()
    errors=[]
    page.on("pageerror",lambda e: errors.append(str(e)))
    outside=[]
    page.on("request",lambda req: outside.append(req.url) if not req.url.startswith((url,"blob:","data:")) else None)
    page.clock.install()
    page.goto(url)
    expect(page.get_by_role("heading",name="Доска общения")).to_be_visible()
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
    page.get_by_role("button",name="Включить камеру").click()
    expect(page.get_by_role("button",name="Калибровка")).to_be_visible(timeout=15000)
    page.get_by_role("button",name="Калибровка").click()
    expect(page.locator(".calibration")).to_be_visible()
    assert page.locator(".shell > div").first.get_attribute("inert") is not None
    for _ in range(13):
        box=page.locator(".calibration-target").bounding_box()
        page.evaluate("p=>window.mockPoint(p)", {"x":box["x"]+box["width"]/2,"y":box["y"]+box["height"]/2})
        page.clock.run_for(2050)
    expect(page.get_by_role("button",name="Включить взгляд")).to_be_visible()
    assert page.evaluate("window.mockRecords") > 20
    page.get_by_role("button",name="Включить взгляд").click()
    expect(page.locator(".indicator")).to_have_text("Взгляд активен")
    # Stop releases all media tracks, including stream owned by external tracker.
    page.keyboard.press("Escape")
    expect(page.locator(".indicator")).to_have_text("Ручной режим")
    assert page.evaluate("window.mockStopped && window.mockTrack.readyState==='ended'")
    assert not errors, errors
    assert not outside, outside
    context.close()

    narrow=browser.new_page(viewport={"width":390,"height":844})
    narrow.goto(url)
    expect(narrow.get_by_role("button",name="Пить",exact=True)).to_be_visible()
    assert narrow.evaluate("document.documentElement.scrollWidth <= innerWidth")
    narrow.get_by_role("button",name="Помощь",exact=True).click()
    narrow.get_by_role("button",name="Подтвердить").click()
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
    page.get_by_role("button",name="Включить камеру").click()
    expect(page.get_by_role("button",name="Калибровка")).to_be_visible(timeout=45000)
    page.evaluate("()=>window.actualTrack=document.getElementById('webgazerVideoFeed').srcObject.getVideoTracks()[0]")
    assert page.evaluate("window.actualTrack.readyState")=="live"
    page.get_by_role("button",name="Выключить камеру (Esc)").click()
    expect(page.locator(".indicator")).to_have_text("Ручной режим")
    assert page.evaluate("window.actualTrack.readyState")=="ended"
    assert not errors, errors
    assert not outside, outside
    context.close()
    print("actual WebGazer and local MediaPipe assets: synthetic camera started/stopped, no external requests")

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
                        run(browser,url)
                        actual_local_tracker(browser,url)
                        print(f"deployment prefix {prefix}: passed")
                    finally:
                        server.shutdown()
        finally:
            browser.close()
