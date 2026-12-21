"""Real Linux Gecko synthetic-camera compatibility diagnostic.

The headless runner may not have a WebGL context. This is not a human gaze
accuracy test. A known graphics capability error must be explicit, fail before
WebEyeTrack camera permission and leave the manual fallback intact.
"""
import functools
import http.server
import threading
from playwright.sync_api import sync_playwright,expect
from browser_smoke import Quiet,DIST


def check_engine(page, engine, video_id):
    select=page.get_by_role("combobox",name="Движок взгляда")
    select.select_option(engine)
    page.get_by_role("button",name="Включить камеру").click()
    page.wait_for_function("""()=>document.querySelector('.startup-status span')?.textContent?.includes('Ошибка:')
      || Array.from(document.querySelectorAll('button')).some(x=>x.textContent.trim()==='Калибровка')""",timeout=100000)
    if not page.get_by_role("button",name="Калибровка").count():
        status=page.locator(".startup-status").inner_text()
        print(engine,"controlled startup failure:",status)
        if engine=="webeyetrack":
            assert "graphics-context" in status or "unsupported" in status,status
        else:
            assert any(code in status for code in ("graphics-context","unsupported","model-load")),status
        expect(page.locator(".indicator")).to_have_text("Ручной режим")
        expect(page.locator("#"+video_id)).to_have_count(0)
        expect(page.get_by_role("button",name="Включить взгляд")).to_have_count(0)
        return
    page.evaluate("(id)=>window.firefoxTrack=document.getElementById(id).srcObject.getVideoTracks()[0]",video_id)
    page.get_by_role("button",name="Показать камеру").click()
    expect(page.locator(".preview-heading")).to_contain_text("Видео работает",timeout=15000)
    assert page.evaluate("document.querySelector('.camera-preview video').srcObject.getVideoTracks()[0]===window.firefoxTrack")
    page.wait_for_timeout(1000)
    assert "Ошибка обработки кадра" not in page.locator(".signal-status").first.inner_text()
    page.get_by_role("button",name="Выключить камеру (Esc)").click()
    assert page.evaluate("firefoxTrack.readyState")== "ended"
    print(engine,"synthetic stream processed and released")


def run(browser,url):
    context=browser.new_context(viewport={"width":1280,"height":920})
    page=context.new_page()
    outside=[];errors=[]
    page.on("pageerror",lambda e: errors.append(str(e)))
    def route_local(route):
        if route.request.url.startswith((url,"blob:","data:")):route.continue_()
        else:outside.append(route.request.url);route.abort()
    page.route("**/*",route_local)
    page.goto(url)
    check_engine(page,"webeyetrack","webeyetrackVideoFeed")
    check_engine(page,"webgazer","webgazerVideoFeed")
    assert not outside,outside
    assert not errors,errors
    context.close()


if __name__=="__main__":
    with sync_playwright() as pw:
        browser=pw.firefox.launch(firefox_user_prefs={
            "media.navigator.streams.fake":True,
            "media.navigator.permission.disabled":True,
            "webgl.force-enabled":True,
        })
        try:
            for prefix in ("/","/srw/"):
                with http.server.ThreadingHTTPServer(("127.0.0.1",0),functools.partial(Quiet,directory=str(DIST),subpath=prefix)) as server:
                    threading.Thread(target=server.serve_forever,daemon=True).start()
                    url=f"http://127.0.0.1:{server.server_port}{prefix}"
                    try:
                        run(browser,url)
                        print("Firefox",prefix,"controlled capability behavior verified")
                    finally:server.shutdown()
        finally:browser.close()
