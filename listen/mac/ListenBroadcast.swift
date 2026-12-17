import AppKit
import Foundation

// Only the Spotify app's current item is read, and only after local confirmation.
private let database = "https://project-0cbb7d36-56e5-441e-8fe-default-rtdb.europe-west1.firebasedatabase.app/listen/pair/"
private let readSpotify = """
tell application "Spotify"
    if player state is stopped then return {}
    set song to current track
    return {spotify url of song, name of song, artist of song, artwork url of song, duration of song, player position, (player state is playing)}
end tell
"""
struct Sample: Codable {
    var type = ""
    var id = ""
    var title = ""
    var author = ""
    var art = ""
    var duration: Double = 0
    var pos: Double = 0
    var playing = false
    var status = ""

    static func song(url: String, title: String, author: String, artwork: String,
                     length: Double, position: Double, playing: Bool) -> Sample? {
        let link = url.hasPrefix("spotify:") ? "https://open.spotify.com/" + url.dropFirst(8).replacingOccurrences(of:":",with:"/") : url
        guard let parsed = URL(string:link), parsed.host=="open.spotify.com",
              parsed.pathComponents.count==3,
              ["track","episode"].contains(parsed.pathComponents[1]) else {return nil}
        let code=parsed.pathComponents[2]
        guard code.range(of:"^[A-Za-z0-9]{22}$",options:.regularExpression) != nil else {return nil}
        let art=artwork.range(of:"^https://i\\.scdn\\.co/image/[A-Fa-f0-9]{30,60}$",options:.regularExpression) != nil ? artwork : ""
        // Spotify's Mac scripting dictionary says seconds, but its duration field returns milliseconds.
        let seconds=length/1000
        return Sample(type:parsed.pathComponents[1],id:code,title:String(title.prefix(120)),
                      author:String(author.prefix(60)),art:art,duration:seconds,pos:position,playing:playing)
    }
}
@MainActor final class App: NSObject, NSApplicationDelegate {
    var statusItem: NSStatusItem?
    var session: Task<Void,Never>?
    var active: URL?
    var launched=false
    var pending: URL?
    let network: URLSession = {
        let config=URLSessionConfiguration.ephemeral
        config.timeoutIntervalForRequest=5
        config.requestCachePolicy = .reloadIgnoringLocalCacheData
        return URLSession(configuration:config)
    }()

    func applicationDidFinishLaunching(_ notification:Notification) {
        launched=true
        if let url=pending { begin(url) }
        else {
            DispatchQueue.main.asyncAfter(deadline:.now()+0.8) { [weak self] in
                guard let self, active==nil, pending==nil else {return}
                NSWorkspace.shared.open(URL(string:"https://alyoshalatyntsev.github.io/listen/")!)
                NSApp.terminate(nil)
            }
        }
    }

    func application(_ application:NSApplication, open urls:[URL]) {
        guard let url=urls.first, url.scheme=="listen-spotify", url.host=="share",
              url.path.range(of:"^/[a-f0-9]{32}$",options:.regularExpression) != nil else {return}
        pending=url
        if launched {begin(url)}
    }

    func begin(_ url:URL) {
        guard active==nil else {return}
        let endpoint=URL(string:database+url.lastPathComponent+"/")!
        active=endpoint
        session=Task {
            // Verify the short-lived pairing before asking for access or reading Spotify.
            var paired=false
            for _ in 0..<6 {
                if await valid(endpoint){ paired=true;break }
                try? await Task.sleep(for:.milliseconds(650))
            }
            guard paired else { NSApp.terminate(nil);return }
            let alert=NSAlert()
            alert.messageText="Share your Spotify track in Listen?"
            alert.informativeText="Everyone visiting the public Listen page can see the title, artwork, link and playback position. Tracks can appear in the shared history. Use the menu bar to stop sharing."
            alert.addButton(withTitle:"Share track")
            alert.addButton(withTitle:"Cancel")
            NSApp.activate(ignoringOtherApps:true)
            guard alert.runModal() == .alertFirstButtonReturn else {
                _=await send(Sample(status:"denied"),to:endpoint)
                NSApp.terminate(nil);return
            }
            guard await valid(endpoint) else { NSApp.terminate(nil);return }
            showMenu()
            let script=NSAppleScript(source:readSpotify)
            var last=0.0,check=0.0,previous:Sample?
            var hadSong=false
            while !Task.isCancelled {
                let now=Date().timeIntervalSince1970
                if now-check>5 {
                    guard await valid(endpoint) else {break}
                    check=now
                }
                if Task.isCancelled {return}
                var s=sample(script)
                if s.status=="waiting" && hadSong { s=Sample(status:"stopped") }
                if s.playing {hadSong=true}
                let expected=(previous?.pos ?? 0)+((previous?.playing ?? false) ? now-last:0)
                if s.id != previous?.id || s.playing != previous?.playing || s.status != previous?.status ||
                    now-last>9 || abs(s.pos-expected)>1.25 {
                    if await send(s,to:endpoint){previous=s;last=now}
                }
                if s.status=="denied" || s.status=="stopped" {break}
                try? await Task.sleep(for:.seconds(1))
            }
            if !Task.isCancelled {NSApp.terminate(nil)}
        }
    }

    func showMenu(){
        let item=NSStatusBar.system.statusItem(withLength:NSStatusItem.variableLength)
        item.button?.image=NSImage(systemSymbolName:"dot.radiowaves.left.and.right",accessibilityDescription:"Broadcasting Spotify")
        item.button?.toolTip="Listen is sharing your Spotify track"
        let menu=NSMenu()
        let stop=NSMenuItem(title:"Stop broadcasting Spotify",action:#selector(stopSharing),keyEquivalent:"")
        stop.target=self
        menu.addItem(stop)
        item.menu=menu
        statusItem=item
    }
    @objc func stopSharing(){
        session?.cancel()
        Task{
            if let endpoint=active { _=await send(Sample(status:"stopped"),to:endpoint) }
            NSApp.terminate(nil)
        }
    }

    func sample(_ script:NSAppleScript?) -> Sample {
        guard !NSRunningApplication.runningApplications(withBundleIdentifier:"com.spotify.client").isEmpty else {return Sample(status:"waiting")}
        var error:NSDictionary?
        guard let list=script?.executeAndReturnError(&error),error==nil else {return Sample(status:"denied")}
        guard list.numberOfItems==7 else {return Sample(status:"waiting")}
        func text(_ k:Int)->String {list.atIndex(k)?.stringValue ?? ""}
        return Sample.song(url:text(1),title:text(2),author:text(3),artwork:text(4),
                           length:list.atIndex(5)?.doubleValue ?? 0,position:list.atIndex(6)?.doubleValue ?? 0,
                           playing:list.atIndex(7)?.booleanValue ?? false) ?? Sample(status:"waiting")
    }
    func valid(_ base:URL) async -> Bool {
        do {
            let (data,response)=try await network.data(from:base.appendingPathComponent("lease.json"))
            guard let http=response as? HTTPURLResponse, http.statusCode==200,
                  let time=try? JSONDecoder().decode(Double.self,from:data) else {return false}
            return abs(Date().timeIntervalSince1970-time/1000)<25
        }catch{return false}
    }
    func send(_ sample:Sample,to base:URL) async -> Bool{
        do {
            let body=String(decoding:try JSONEncoder().encode(sample),as:UTF8.self)
            var request=URLRequest(url:base.appendingPathComponent("update.json"))
            request.httpMethod="PUT"
            request.setValue("application/json",forHTTPHeaderField:"Content-Type")
            request.httpBody=try JSONSerialization.data(withJSONObject:["at":[".sv":"timestamp"],"body":body])
            let (_,r)=try await network.data(for:request)
            return (r as? HTTPURLResponse)?.statusCode==200
        }catch{return false}
    }
}
if CommandLine.arguments.contains("--check") {
    let song=Sample.song(url:"https://open.spotify.com/track/0123456789012345678901",title:"Sample",author:"Author",artwork:"",length:198000,position:29.6,playing:true)!
    precondition(song.duration==198 && song.playing && song.id=="0123456789012345678901")
    precondition(Sample.song(url:"https://example.org/track/0123456789012345678901",title:"",author:"",artwork:"",length:0,position:0,playing:false)==nil)
    print("Spotify metadata check passed")
    exit(0)
}
MainActor.assumeIsolated {
    let app=NSApplication.shared
    let delegate=App()
    app.delegate=delegate
    app.setActivationPolicy(.accessory)
    withExtendedLifetime(delegate) { app.run() }
}
