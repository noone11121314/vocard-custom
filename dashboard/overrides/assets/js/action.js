const doneTypingInterval = 700 // was 2000 (Patch 24)
const maxRecommendationTracks = 150

var typingTimer
var lastQueueScrollTop = 0
var debounceTimer

var selectedPlaylistPayload = {}
var pageStack = []

function getFooterHtml() {
    var footerHtml = $(".section.footer").html()
    return `<div class="section footer">${footerHtml}</div>`
}

function removeContextMenu() {
    $(".context-menu").remove()
    $("*").off("scroll.contextMenu")
}

// Patch 55 (#11): every page has its own URL (#/explore, #/track/<id>, ...)
// and each page you open is a browser-history entry, so the browser's (or
// phone's) Back steps back through the pages you opened instead of leaving
// the dashboard for the Discord login page. The header's back arrow does the
// same. Reloading keeps you on the page you were on.
const staticPageRoutes = {
    "main-page": "",
    "no-history-found": "",
    "explore-page": "explore",
    "full-history-page": "history",
    "cantus-page": "cantus",
    "settings-page": "servers",
    "user-settings-page": "settings",
}
var routerBusy = false // true while showing a page for Back/Forward/reload
var routeExtras = {} // route -> what's needed to rebuild it (online playlists)
var currentRouteDepth = 0 // how many pages deep the current history entry is
var routerReady = false // URLs are only recorded once the page in the URL was reopened
var currentPageId = null // the page last switched to (still fading in, perhaps)

// The URL route of a page, or null for pages that never get a URL of their
// own (bot-not-found, no-lyrics-found, ...).
function routeForPage(pageId) {
    if (pageId in staticPageRoutes) return staticPageRoutes[pageId]
    const $page = $(`#${pageId}`)
    const id = (prefix) => encodeURIComponent(pageId.slice(prefix.length))
    if (pageId.startsWith("track-page-")) return $page.data("id") ? `track/${encodeURIComponent($page.data("id"))}` : null
    if (pageId.startsWith("lyrics-page-")) return $page.data("track") ? `lyrics/${encodeURIComponent($page.data("track"))}` : null
    if (pageId.startsWith("server-page-")) return `servers/${id("server-page-")}`
    if (pageId.startsWith("playlist-page-")) return `playlist/${id("playlist-page-")}`
    return null
}

function routeFromHash() {
    return location.hash.replace(/^#\/?/, "")
}

// The page currently on show for a route, if it's still on the page.
function findPageForRoute(route) {
    let found = null
    $(".main-container > .sections").each(function () {
        if (this.id && this.id !== "no-history-found" && routeForPage(this.id) === route) {
            found = this.id
            return false
        }
    })
    return found
}

// Records the page just opened as a new browser-history entry.
function syncUrl(pageId) {
    if (routerBusy || !routerReady) return
    const route = routeForPage(pageId)
    if (route === null) return
    const cur = history.state && history.state.dash ? history.state : null
    if (cur && cur.route === route) return
    const url = route ? `#/${route}` : location.pathname + location.search
    const state = { dash: true, route, depth: route ? (cur ? cur.depth + 1 : 1) : 0, extra: routeExtras[route] }
    // The first page of a visit replaces the entry it was loaded on rather
    // than stacking on top of it.
    if (!cur) history.replaceState(state, "", url)
    else history.pushState(state, "", url)
    currentRouteDepth = state.depth
}

function backToLastPage() {
    // Patch 55 (#11): the header's back arrow is the browser's Back.
    if (history.state && history.state.dash && history.state.depth > 0) {
        return history.back()
    }
    let lastPage = pageStack.pop()
    let prePage = pageStack[pageStack.length - 1]

    if (prePage != undefined) {
        changePage(prePage.pageId)
    } else {
        changePage("main-page")
    }

    if (lastPage && lastPage.removeAfterPop) {
        $(`#${lastPage.pageId}`).remove()
    }
}

function closeAllModals() {
    const $modals = $(document).find(".modal-background")

    $modals.each(function () {
        const $modal = $(this)
        $modal.addClass("inactive")
        setTimeout(() => {
            $modal.remove()
        }, 500)
    })
}

function updateWarningBar(status) {
    var warningBar = $(".warning-bar")
    status ? warningBar.fadeIn() : warningBar.fadeOut()
}

function updatePrimaryColor(color) {
    const $colorSelectContainer = $("#user-settings-page .color-select-container")

    const $colorOption = $colorSelectContainer.find(`.color[data-id="${color}"]`)

    if ($colorOption.length) {
        $colorSelectContainer.find(".color").removeClass("selected")
        $colorOption.addClass("selected")
    }

    const htmlElement = $("html")
    const hasLightTheme = htmlElement.hasClass("light-theme")

    // Update the HTML element's class list
    htmlElement.attr("class", function (i, c) {
        const currentClasses = (c || "").split(/\s+/)

        // Remove all classes that start with "color-"
        const remainingClasses = currentClasses.filter((cls) => !cls.startsWith("primary-") && cls !== "light-theme")

        return (hasLightTheme ? "light-theme " : "") + remainingClasses.join(" ") + (remainingClasses.length ? " " : "") + `primary-${color}`
    })
}

function toggleQueueView(init = false) {
    const container = $(".queue-container")
    if (window.matchMedia("(max-width: 768px)").matches) {
        container.toggleClass("active")
        if (container.hasClass("active")) {
            $("#queue-overlay").show()
        } else {
            $("#queue-overlay").hide()
        }
        return
    }
    // On desktop, use .close
    const isClose = container.hasClass("close")
    $("#toggle-queue-view").toggleClass("active", isClose)
    container.toggleClass("close")
    if (!init) {
        localStorage.setItem("queueView", isClose)
    }
}

function changePage(page, stack = false, removeAfterPop = true) {
    const $backMainBtn = $(".back-page-btn")
    const $headerBtn = $(".header-btn")
    const $visibleSection = $(".main-container").find(".sections:visible")

    let $activeMenuBtn = $(`#menu-${page}`)
    if ($activeMenuBtn.length > 0) {
        $(".menu-container .menu-btn").removeClass("active")
        $activeMenuBtn.addClass("active")
    }

    // Patch 55 (#11): finish any half-done fade first. Opening a page while
    // the arrow was still fading out (e.g. right after the Home lists
    // loaded) used to leave the new page with no back arrow at all.
    $backMainBtn.stop(true, true)
    $headerBtn.stop(true, true)
    currentPageId = page

    if (["main-page", "no-history-found"].includes(page)) {
        $backMainBtn.fadeOut(350, () => {
            $headerBtn.fadeIn(400)
        })
    } else if (["bot-not-found", "rate-limited"].includes(page)) {
        $backMainBtn.fadeOut(300)
        $headerBtn.fadeOut(350)
    } else {
        if ($backMainBtn.css("display") === "none") {
            $backMainBtn.fadeIn(300, function () {
                $backMainBtn.css("display", "flex")
            })
            $headerBtn.fadeIn(400)
        }
    }

    if (stack && pageStack[pageStack.length - 1]?.pageId != page) {
        pageStack.push({ pageId: page, removeAfterPop })
    }

    if (page == "main-page") {
        while (pageStack.length > 0) {
            const lastPage = pageStack.pop()
            if (lastPage.removeAfterPop) {
                $(`#${lastPage.pageId}`).remove()
            }
        }
    }

    if ($visibleSection.length > 0) {
        $visibleSection.fadeOut(0, () => {
            $(`#${page}`).fadeIn(350)
        })
    } else {
        $(`#${page}`).fadeIn(350)
    }

    syncUrl(page)
}

function buildPlaylistHtml(dataId, playlist, type) {
    let totalTime = 0
    let decodedTracks = [] // Store the decoded tracks

    // Decode all tracks once and calculate totalTime
    if (playlist?.tracks) {
        decodedTracks = playlist.tracks.map((trackId) => {
            const track = decode(trackId) // Decode the track once
            totalTime += track.length // Add to totalTime
            return track // Store the decoded track
        })
    }

    // Helper: Generate playlist image HTML
    const buildPlaylistImage = () => {
        if (playlist?.thumbnail) {
            return `<img src="${playlist.thumbnail}" onerror="this.src='/static/img/notFound.png'" alt="">`
        }

        if (decodedTracks.length > 0) {
            let trackImagesHtml = `<div class="image">`
            decodedTracks.slice(0, 4).forEach((track) => {
                trackImagesHtml += `<img src="${track.artworkUrl}" alt="">`
            })
            trackImagesHtml += `</div>`
            return trackImagesHtml
        }

        // Default skeleton loader if no thumbnail or tracks
        return `<div class="image skeleton"></div>`
    }

    // Helper: Generate track rows HTML
    const buildTrackRows = () => {
        if (!playlist?.tracks) {
            return `<div class="center"><div class="loader"></div></div>`
        }

        return decodedTracks
            .map((track, i) => {
                return buildTrackRowHtml(i + 1, track)
            })
            .join("")
    }

    // Main playlist page HTML
    return (playlistPageHtml = `
        <div class="sections" id="playlist-page-${dataId}" data-id="${dataId}" data-type="${type}" data-href="${playlist.href}">
            <div class="section">
                <div class="track-header">
                    <div class="left">
                        ${buildPlaylistImage()}
                        <div class="track-info">
                            <p class="small ${playlist?.type ? "" : "skeleton"}">${playlist?.type ? capitalize(localeTexts.playlist.type[playlist.type]) : ""}</p>
                            <h1 class="large ${playlist?.name ? "" : "skeleton"}">${playlist?.name || ""}</h1>
                            <p class="middle ${playlist?.tracks ? "" : "skeleton"}">
                                ${playlist?.tracks ? `${playlist.tracks.length}&nbsp;Songs • ${msToReadableTime(totalTime)}` : ""}
                            </p>
                        </div>
                    </div>
                    ${
                        playlist?.tracks
                            ? `<div class="actions">
                                <span class="material-symbols-outlined filled clickable large playlist-play">play_circle</span>
                                <span class="material-symbols-outlined clickable middle playlist-more">more_horiz</span>
                            </div>`
                            : ""
                    }
                </div>
            </div>

            <div class="section">
                <div class="track-rows">${buildTrackRows()}</div>
            </div>
            ${getFooterHtml()}
        </div>
    `)
}

function buildTrackRowHtml(index, track) {
    return `<div class="track-row" data-id="${track.trackId}">
        <div class="left">
            <span>${index}</span>
            <img src="${track.artworkUrl}" onerror="this.src='/static/img/notFound.png'" alt="">
            <div class="track-info">
                <p class="title">${track.title}</p>
                <p class="description">${cantusTagHtml(track)}${track.author}</p>
            </div>
        </div>
        <div class="right">
            <p>${msToReadableTime(track.length)}</p>
            <span class="material-symbols-outlined clickable">more_horiz</span>
        </div>
    </div>`
}

function buildTrackCardHtml(track) {
    return `<div class="card" data-id="${track.trackId}" data-type="track">
        <div class="thumbnail">
            <img src="${track.artworkUrl}" onerror="this.src='/static/img/notFound.png'" alt="">
            <span class="material-symbols-outlined filled">play_circle</span>
        </div>
        <div class="track-info">
            <p class="title">${track.title}</p>
            <p class="description">${cantusTagHtml(track)}${track.author}</p>
        </div>
    </div>`
}

function buildPlaylistCardHtml(playlist) {
    return `<div class="card" data-id="${playlist.id}" data-type="playlist" data-href="${playlist.href}">
        <div class="thumbnail">
            <img src="${playlist.imageUrl}" onerror="this.src='/static/img/notFound.png'" alt="">
            <span class="material-symbols-outlined filled">play_circle</span>
        </div>
        <div class="track-info">
            <p class="title">${playlist.title}</p>
            <p class="description">${playlist.description}</p>
        </div>
    </div>`
}

// Pulled out of buildQueueTrackHtml so a prefetchStatus tick (which can fire
// many times a second while a track downloads) can patch just these two
// slots in an already-rendered queue card instead of forcing a full
// $("#queue").html(...) rebuild of every card - that was tearing down and
// recreating the very DOM elements Sortable.js tracks for drag-to-reorder,
// which is what made dragging a song up/down look like the whole list kept
// "refreshing" out from under the drag.
function buildPrefetchPiecesHtml(prefetchState) {
    const isLoading = prefetchState?.status === "loading"
    const isReady = prefetchState?.status === "ready"
    const hasProgress = isLoading && typeof prefetchState.progress === "number"

    // Ready: a small checkmark next to the track (same slot the loading
    // indicator uses) - this track is fully cached and will start instantly.
    const tick = isReady
        ? `<span class="material-symbols-outlined filled prefetch-ready" title="Ready to play" style="flex: none; font-size: 1.1rem; color: #4caf50;">check_circle</span>`
        : ""

    // Loading, but no size known yet (right at the very start of a
    // download): fall back to the old indeterminate spinner rather than a
    // progress bar stuck at 0%.
    const spinner = isLoading && !hasProgress
        ? `<div class="loader" title="Pre-loading..." style="width: 0.7rem; flex: none;"></div>`
        : ""

    // Loading with a known fraction: a thin progress bar under the title/
    // author, filling left-to-right as the background download proceeds.
    const progressPct = hasProgress ? Math.round(Math.max(0, Math.min(1, prefetchState.progress)) * 100) : 0
    const progressBar = hasProgress
        ? `<div class="prefetch-bar" title="Pre-loading... ${progressPct}%"
               style="height: 3px; border-radius: 2px; background: rgba(255,255,255,0.15); margin-top: 4px; overflow: hidden;">
             <div style="height: 100%; width: ${progressPct}%; background: currentColor; transition: width 0.3s linear;"></div>
           </div>`
        : ""

    return { indicatorHtml: `${tick}${spinner}`, progressHtml: progressBar }
}

// Patch 40: menu for a played song in the History list. (Also fixed: menus
// passed "AddToQueue" but the item is keyed "addToQueue", so "Add to queue"
// silently never appeared in the track-page and playlist menus.)
const HISTORY_MENU = ["addToQueue", "playNext", "backTo", "getRecommendation", "getLyrics", "playlistAddTrack", "copyLink"]
const CLEARED_MENU = HISTORY_MENU.filter((item) => item !== "backTo")  // Issue #22

function buildQueueTrackHtml(track, prefetchState, { nowPlaying = false } = {}) {
    const { indicatorHtml, progressHtml } = buildPrefetchPiecesHtml(prefetchState)
    // Patch 39: the current song at the top of the History list - marked in
    // the existing two-line layout (the track-info block clips a third line):
    // "Now playing · artist" and an equalizer icon in the indicator slot.
    // opacity: 1 because the stock CSS hides every span in a queue card until
    // hover (that's how it hides the "..." menu button).
    // Patch 47: a "Cantus" tag in front of the artist for Cantus songs.
    const description = nowPlaying
        ? `<span style="color: var(--primary); font-weight: 600; opacity: 1;">Now playing</span> · ${cantusTagHtml(track)}${track.author}`
        : cantusTagHtml(track) + track.author
    const indicator = nowPlaying
        ? `<span class="material-symbols-outlined" title="Now playing" style="flex: none; font-size: 1.15rem; color: var(--primary); opacity: 1;">graphic_eq</span>`
        : indicatorHtml

    return `<div class="track${nowPlaying ? " history-now-playing" : ""}" data-id="${track.trackId}">
        <div class="left">
            <div class="thumbnail">
                <img class="track-img" src="${track.artworkUrl}" onerror="this.src='/static/img/notFound.png'" alt="">
                <img class="requester-img" src="${track?.requester?.avatarUrl}" onerror="this.src='/static/img/notFound.png'" alt="">
            </div>
            <div class="track-info">
                <p class="title">${track.title}</a>
                <p class="description">${description}</a>
                <div class="prefetch-progress-slot">${progressHtml}</div>
            </div>
        </div>
        <span class="prefetch-indicator-slot" style="display: contents;">${indicator}</span>
        <span class="material-symbols-outlined clickable">more_horiz</span>
    </div>`
}

function buildLyricHtml(pageId, data) {
    // Constants for fallback values
    const DEFAULT_OPTION_COUNT = 4
    const DEFAULT_LYRIC_LINES = 12

    // Destructure data with fallback defaults
    const { title = "Untitled", lyrics = null } = data || {}

    // Helper function to generate lyrics options
    const generateOptions = () => {
        if (lyrics) {
            return Object.entries(lyrics)
                .map(([key], index) => `<div class="option ${index === 0 ? "active" : ""}">${key}</div>`)
                .join("")
        }
        return Array.from({ length: DEFAULT_OPTION_COUNT }, () => `<div class="option"></div>`).join("")
    }

    // Helper function to generate lyrics
    const generateLyrics = () => {
        if (lyrics) {
            return (lyrics.default || []).map((line) => `<p class="line">${line.replace(/\n/g, "<br>")}</p>`).join("")
        }
        return Array.from({ length: DEFAULT_LYRIC_LINES }, () => `<p class="line"></p>`).join("")
    }

    // Generate HTML structure
    return `
        <div class="sections" id="${pageId}">
            <div class="section">
                <div class="header">
                    <div class="sub-title">
                        <h2>${title}</h2>
                    </div>
                </div>
                <div class="lyrics-options ${lyrics ? "" : "skeleton"}">
                    ${generateOptions()}
                </div>
                <div class="lyrics ${lyrics ? "" : "skeleton"}">
                    ${generateLyrics()}
                </div>
            </div>
        </div>
    `
}

// Issue #18: the DJ users picker (names come from Discord: always escaped).
function escapeSettingText(text) {
    return String(text ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c])
}

function djUsersWidgetHtml(selected, members) {
    const byId = Object.fromEntries((members || []).map((m) => [String(m.id), m]))
    const chosen = (selected || []).map(String)
    const chips = chosen
        .map((id) => {
            const name = byId[id]?.name || id
            return `<span class="dj-user-chip" data-user-id="${escapeSettingText(id)}" style="display:inline-flex;align-items:center;gap:4px;padding:4px 6px 4px 10px;margin:0 6px 6px 0;border-radius:999px;background:rgba(255,255,255,0.1)">${escapeSettingText(name)}<span class="material-symbols-outlined dj-user-remove" title="Remove" style="cursor:pointer;font-size:16px">close</span></span>`
        })
        .join("")
    const options = (members || [])
        .filter((m) => !chosen.includes(String(m.id)))
        .map((m) => `<option value="${escapeSettingText(m.id)}">${escapeSettingText(m.name)}${m.username && m.username !== m.name ? ` (@${escapeSettingText(m.username)})` : ""}</option>`)
        .join("")
    return `<div class="dj-users-chips">${chips || `<span class="desc" style="opacity:.6">Nobody yet</span>`}</div>
        <select class="text-input dj-user-add" style="max-width:260px"><option value="">Add a person...</option>${options}</select>`
}

function djUsersChanged(player, $widget, ids) {
    player.modifySettings.dj_users = ids
    $widget.html(djUsersWidgetHtml(ids, player.currentSettings?.options?.members))
    $(".changes-bar").addClass("show")
}

function buildSettingPageHtml(guildId, data) {
    const generateField = (key, fieldData) => {
        let sectionHtml = ""

        switch (fieldData.inputType) {
            case "members":
                sectionHtml = `<div class="dj-users" data-setting="${escapeSettingText(key)}" style="display:flex;flex-direction:column;align-items:flex-end;max-width:60%">${djUsersWidgetHtml(fieldData.default, fieldData.options)}</div>`
                break

            case "text":
                sectionHtml = `<input data-id="${key}" class="text-input" type="text" placeholder="${fieldData?.placeholder}" value="${fieldData.default || ""}" maxlength="${
                    fieldData.maxLength
                }">`
                break

            case "dropdown":
                sectionHtml = `<div class="select-container">
                    <div class="selected-container">
                        <p data-id="${key}">${fieldData.default || ""}</p>
                        <span class="material-symbols-outlined">keyboard_arrow_up</span>
                    </div>
                    <div class="options">
                        ${fieldData.options.map((option) => `<p class="option">${option}</p>`).join("")}
                    </div>
                </div>`
                break

            case "switch":
                sectionHtml = `
                    <label class="switch">
                        <input data-id="${key}" type="checkbox" ${fieldData.default ? "checked" : ""}>
                        <span class="switch-slider"></span>
                    </label>`
                break
        }

        return `
            <div class="settings-row ${fieldData.optionClasses.join(" ")}">
                <div class="info">
                    <h3 class="title">${fieldData.title}</h3>
                    <p class="desc">${fieldData.description}</p>
                </div>
                ${sectionHtml}
            </div>`
    }

    // Generate all fields dynamically
    const fieldsHtml = Object.entries(data.fields)
        .map(([key, field]) => generateField(key, field))
        .join("")

    return `
        <div class="sections" id="server-page-${guildId}" style="position: relative;">
            <div class="section">
                <div class="header ${data?.guild ? "" : "skeleton"}">
                    <div class="header-icon">
                        <img 
                            src="${data?.guild?.avatar || ""}" 
                            alt="${data?.guild?.name ?? ""}"
                            ${data?.guild ? `onerror='this.src="/static/img/notFound.png"'` : ""}
                            
                        >
                        <div class="sub-title">
                            <h2>${data?.guild?.name ?? ""}</h2>
                            <p>${data?.guild ? localeTexts.settings.variable.headerDescription : ""}</p>
                        </div>
                    </div>
                </div>
            </div>

            ${
                fieldsHtml
                    ? `<div class="section">
                    <div class="header">
                        <h2>${localeTexts.settings.variable.general}</h2>
                    </div>
                    ${fieldsHtml}
                </div>`
                    : `<div class="center">
                        <div class="loader"></div>
                    </div>`
            }

            <div class="changes-bar">
                <div class="left">
                    <span class="material-symbols-outlined filled">error</span>
                    <p>${localeTexts.settings.variable.barTitle}</p>
                </div>
                <div class="right">
                    <p class="reset">${localeTexts.settings.variable.barAction1}</p>
                    <p class="submit">${localeTexts.settings.variable.barAction2}</p>
                </div>
            </div>
        </div>
    `
}

function buildModalHtml(data) {
    // Helper function to generate input fields
    const generateField = (key, fieldData) => {
        let sectionHtml = ""

        switch (fieldData.inputType) {
            case "text":
                sectionHtml = `
                    <p class="title">${fieldData.title}</p>
                        <input type="text" placeholder="${fieldData.placeholder}" data-id="field-${key}" maxlength="${fieldData.maxLength}">
                    <p class="error-msg"></p>
                `
                break
            case "dropdown":
                const optionsHTML = Object.entries(fieldData.options)
                    .map(
                        ([key, value]) => `
                        <p class="option" data-id="${key}" data-trigger="${value.triggerClass.join(",")}">
                            ${value.title}
                        </p>`
                    )
                    .join("")

                sectionHtml = `
                    <p class="title">${fieldData.title}</p>
                    <div class="select-container">
                        <div class="selected-container" data-id="field-${key}" data-value="${fieldData.default}">
                            <p>${fieldData.options[fieldData.default]?.title}</p>
                            <span class="material-symbols-outlined">arrow_drop_up</span>
                        </div>
                        <div class="options">${optionsHTML}</div>
                    </div>
                `
                break
        }
        return `<div class="section" data-id="${key}" ${fieldData.disable ? 'data-type="canTrigger" style="display: none;"' : ""}>
            ${sectionHtml}
        </div>`
    }

    // Generate all fields dynamically
    const fieldsHtml = Object.entries(data.fields)
        .map(([key, field]) => generateField(key, field))
        .join("")

    // Return the complete modal HTML
    const dataOptions = Object.entries(data?.dataOptions)
        .map(([key, value]) => `data-${key}="${value}"`)
        .join(" ")

    return `
        <div class="modal-background" data-id="${data.type}" ${dataOptions}>
            <div class="modal-container">
                <div class="header">
                    <div class="top">
                        <div class="icon-background ${data.color}">
                            <span class="material-symbols-outlined ${data.color} icon filled">${data.header.icon}</span>
                        </div>
                        <span class="material-symbols-outlined close clickable">close</span>
                    </div>
                    <h2 class="title">${data.header.title}</h2>
                    <p class="description">${data.header.description}</p>
                </div>

                ${fieldsHtml}

                <div class="footer">
                    <div class="btn close">${localeTexts.cancel}</div>
                    <div class="btn submit ${data.footer.submit.color}">${data.footer.submit.text}</div>
                </div>
            </div>
        </div>
    `
}

function buildShortcutsModalHtml() {
    const shortcuts = [
        {
            category: localeTexts.shortcuts.categories.navigation,
            items: [
                { key: "CMD+/ or Ctrl+/", description: localeTexts.shortcuts.items.showShortcuts },
                { key: "CMD+K or Ctrl+K", description: localeTexts.shortcuts.items.focusSearch },
            ],
        },
        {
            category: localeTexts.shortcuts.categories.playbackControls,
            items: [
                { key: "→", description: localeTexts.shortcuts.items.forward10s },
                { key: "←", description: localeTexts.shortcuts.items.rewind10s },
                { key: "↑", description: localeTexts.shortcuts.items.previousTrack },
                { key: "↓", description: localeTexts.shortcuts.items.nextTrack },
            ],
        },
        {
            category: localeTexts.shortcuts.categories.queueManagement,
            items: [
                { key: "CMD+R or Ctrl+R", description: localeTexts.shortcuts.items.toggleRepeat },
                { key: "CMD+S or Ctrl+S", description: localeTexts.shortcuts.items.toggleShuffle },
            ],
        },
    ]

    const shortcutsHtml = shortcuts
        .map(
            (category) => `
        <div class="shortcuts-category">
            <h3 class="category-title">${category.category}</h3>
            <div class="shortcuts-list">
                ${category.items
                    .map(
                        (item) => `
                    <div class="shortcut-item">
                        <div class="shortcut-key">${item.key}</div>
                        <div class="shortcut-description">${item.description}</div>
                    </div>
                `
                    )
                    .join("")}
            </div>
        </div>
    `
        )
        .join("")

    return `
        <div class="modal-background" data-id="shortcuts">
            <div class="modal-container shortcuts-modal">
                <div class="header">
                    <div class="top">
                        <div class="icon-background">
                            <span class="material-symbols-outlined icon filled">keyboard</span>
                        </div>
                        <span class="material-symbols-outlined close clickable">close</span>
                    </div>
                    <h2 class="title">${localeTexts.shortcuts.title}</h2>
                    <p class="description">${localeTexts.shortcuts.description}</p>
                </div>
                <div class="shortcuts-content">
                    ${shortcutsHtml}
                </div>
                <div class="footer">
                    <div class="btn close">${localeTexts.shortcuts.close}</div>
                </div>
            </div>
        </div>
    `
}

// --- Audio cache manager (local addition - see docs/local-patches.md) ---
// Lets an admin see what voicelink/stream_cache.py has downloaded (yt-dlp
// prefetch cache), how much of STREAM_CACHE_MAX_BYTES is used, and delete
// individual entries - e.g. to force an immediate retry on a stuck/failed
// one instead of waiting out the retry cooldown, or just to free up space.

function formatCacheBytes(bytes) {
    if (bytes < 1024) return `${bytes} B`
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function buildCacheManagerModalHtml(data) {
    const entries = data.entries || []
    const totalBytes = data.totalBytes || 0
    const maxBytes = data.maxBytes || 1
    const usedPct = Math.min(100, Math.round((totalBytes / maxBytes) * 100))

    const statusMeta = {
        downloading: { label: "Downloading…", color: "#02bbff" },
        failed: { label: "Failed", color: "#ff3366" },
        ready: { label: "Ready", color: "#00cc88" },
    }

    const rowsHtml = entries.length
        ? entries
            .slice()
            .sort((a, b) => b.viewCount - a.viewCount)
            .map((entry) => {
                const meta = statusMeta[entry.status] || statusMeta.ready
                const canDelete = entry.status !== "downloading"
                const label = entry.status === "downloading" && typeof entry.progress === "number"
                    ? `${meta.label} ${Math.round(entry.progress * 100)}%`
                    : meta.label
                const displayName = entry.title || entry.videoId
                return `
                <div class="cache-entry-row" style="display:flex; align-items:center; gap:0.75rem; padding:0.5rem 0; border-bottom:1px solid rgba(255,255,255,0.08);">
                    <div style="flex:1; min-width:0; overflow:hidden;">
                        <a href="https://youtu.be/${entry.videoId}" target="_blank" rel="noopener" title="${entry.videoId}"
                           style="color:inherit; text-decoration:underline; font-size:0.85rem; display:block; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${displayName}</a>
                        <div style="font-size:0.7rem; opacity:0.6;">
                            ${formatCacheBytes(entry.size)} · viewed ${entry.viewCount}x${entry.queued ? ' · <span style="color:#ffbb00;">in queue</span>' : ""}
                        </div>
                    </div>
                    <span style="font-size:0.7rem; color:${meta.color}; flex:none;">${label}</span>
                    <span class="material-symbols-outlined cache-entry-delete ${canDelete ? "clickable" : ""}" data-video-id="${entry.videoId}"
                        title="${canDelete ? "Delete from cache" : "Still downloading - can't delete yet"}"
                        style="flex:none; font-size:1.1rem; ${canDelete ? "" : "opacity:0.3; pointer-events:none;"}">delete</span>
                </div>`
            })
            .join("")
        : `<p style="text-align:center; opacity:0.6; padding:1rem 0;">Nothing cached yet.</p>`

    return `
        <div class="modal-background" data-id="cache-manager">
            <div class="modal-container cache-manager-modal">
                <div class="header">
                    <div class="top">
                        <div class="icon-background">
                            <span class="material-symbols-outlined icon filled">storage</span>
                        </div>
                        <span class="material-symbols-outlined close clickable">close</span>
                    </div>
                    <h2 class="title">Audio Cache</h2>
                    <p class="description">Downloaded songs kept on disk so they don't need to be re-fetched.</p>
                </div>
                <div style="padding: 0 1.5rem 0.5rem;">
                    <div style="display:flex; justify-content:space-between; font-size:0.75rem; opacity:0.7; margin-bottom:0.25rem;">
                        <span>${formatCacheBytes(totalBytes)} used</span>
                        <span>${formatCacheBytes(maxBytes)} limit</span>
                    </div>
                    <div style="height:6px; border-radius:3px; background:rgba(255,255,255,0.1); overflow:hidden;">
                        <div style="height:100%; width:${usedPct}%; background:currentColor;"></div>
                    </div>
                </div>
                <div class="cache-entries-list" style="max-height: 40vh; overflow-y: auto; padding: 0 1.5rem;">
                    ${rowsHtml}
                </div>
                <div class="footer">
                    <div class="btn close">Close</div>
                </div>
            </div>
        </div>
    `
}

// Issue #19: a dot under the repeat icon while repeat is on (one song or the
// whole queue), like other music players. updateInfo() sets .active.
function setupRepeatDot() {
    if (document.getElementById("repeat-dot-style")) return
    $("head").append(`<style id="repeat-dot-style">
        #repeat-btn { position: relative; }
        #repeat-btn.active::after {
            content: ""; position: absolute; left: 50%; bottom: -5px; transform: translateX(-50%);
            width: 4px; height: 4px; border-radius: 50%; background: currentColor; pointer-events: none;
        }
    </style>`)
}

// Patch 31: volume control design - pill showing "NN%", grouped with the
// slider, highlighted while dragging, and a speaker icon that follows the
// level. Built from JS/CSS only (no template change), so it can be applied
// to the running dashboard without a restart.
function setupVolumeControl() {
    const $bar = $("#volume-bar")
    const $value = $("#volume-value")
    if (!$bar.length || !$value.length || $bar.parent().hasClass("volume-control")) return

    if (!document.getElementById("volume-control-style")) {
        $("head").append(`<style id="volume-control-style">
            .volume-control { display: flex; align-items: center; gap: 0.6rem; }
            .volume-control .volume-bar { width: 5.5rem; }
            .volume-control .volume-value {
                display: inline-flex; align-items: center; justify-content: center;
                min-width: 3rem; height: 1.5rem; padding: 0 0.55rem; box-sizing: border-box;
                border-radius: 999px; background: var(--bg-light); color: var(--text);
                font-size: 0.75rem; font-weight: 600; line-height: 1; letter-spacing: 0.02em;
                font-variant-numeric: tabular-nums; user-select: none;
                transition: background-color 0.15s ease, color 0.15s ease;
            }
            .volume-control .volume-value::after { content: "%"; margin-left: 1px; font-weight: 500; opacity: 0.6; }
            .volume-control.adjusting .volume-value { background: var(--primary); color: #fff; }
            .volume-control.adjusting .volume-value::after { opacity: 0.8; }
            .volume-control.muted .volume-value { color: var(--text-muted); }
        </style>`)
    }

    const $group = $('<div class="volume-control non-essential"></div>')
    $bar.before($group)
    $group.append($bar, $value)
    $group.next(".btn").attr("title", "Mute / unmute").css("cursor", "pointer")
    $value.removeAttr("style").removeClass("non-essential").addClass("volume-value")
}

function updateVolumeIndicator(volume, adjusting) {
    const v = Number(volume)
    if (Number.isNaN(v)) return
    $("#volume-value").text(v)
    $(".volume-control").toggleClass("muted", v === 0)
    if (adjusting !== undefined) $(".volume-control").toggleClass("adjusting", !!adjusting)
    const icon = v === 0 ? "volume_off" : v < 50 ? "volume_down" : "volume_up"
    $(".volume-control").next(".btn").find(".material-symbols-outlined").first().text(icon)
}

$(document).ready(function () {
    setupVolumeControl()
    setupRepeatDot()
    const player = new Player()
    setInterval(() => player.updateClearedAge(), 30000)

    $(document).keydown(function (e) {
        const $target = $(e.target)
        const isInputField = $target.is("input, textarea") || $target.prop("isContentEditable")
        if (isInputField) return

        const { key, altKey, ctrlKey, metaKey } = e

        const keyMap = {
            focusSearch: "k",
            repeat: "r",
            shuffle: "s",
            seekForward: "ArrowRight",
            seekBackward: "ArrowLeft",
            backTo: "ArrowUp",
            skipTo: "ArrowDown",
            shortcuts: "/",
        }

        // Check for Alt/Cmd or Ctrl + Key combinations
        if (altKey || ctrlKey || metaKey) {
            switch (key) {
                case keyMap.focusSearch:
                    $("#search-query").focus()
                    break
                case keyMap.repeat:
                    if (altKey) {
                        player.repeatMode()
                    } else if (ctrlKey || metaKey) {
                        player.repeatMode()
                    }
                    break
                case keyMap.shuffle:
                    if (altKey) {
                        player.shuffle()
                    } else if (ctrlKey || metaKey) {
                        player.shuffle()
                    }
                    break
                case keyMap.shortcuts:
                    e.preventDefault()
                    closeAllModals()
                    $("html").append(buildShortcutsModalHtml())
                    break
                default:
                    break
            }
        }

        switch (key) {
            case keyMap.seekForward:
                player.seekTo(player.currentPosition + 10000)
                break
            case keyMap.seekBackward:
                player.seekTo(player.currentPosition - 10000)
                break
            case keyMap.backTo:
                player.backTo()
                break
            case keyMap.skipTo:
                player.skipTo()
                break
            default:
                break
        }
    })

    $(".main-container .sections").slice(1).hide()
    changePage("bot-not-found", false, false)
    if (localStorage.getItem("theme") == "light") {
        $("html").addClass("light-theme")
        $("#user-settings-page .settings-row input[data-id='toggle-dark-mode']").prop("checked", false)
    }

    // Check and set the queue view based on local storage
    $("#toggle-queue-view").addClass("active")
    if (localStorage.getItem("queueView") === "false") {
        toggleQueueView(true)
    }

    // Manage menu visibility based on local storage
    const menuView = localStorage.getItem("menuView") === "true"
    $(".menu-container").toggleClass("hide", menuView)

    updatePrimaryColor(localStorage.getItem("primaryColor") ?? "purple")

    // Fade out the screen loader when fonts is loaded
    document.fonts.ready.then(() => {
        $("#screen-loader").delay(2000).fadeOut()
    })

    $("#main-page").on("scroll", function () {
        if ($(this).scrollTop() + $(this).innerHeight() >= $(this)[0].scrollHeight * 0.85) {
            let loader = $("#recommendation-tracks-loader")

            let totalTracks = $("#history-tracks, #recommendation-tracks").find("[data-id]").length

            if (totalTracks > maxRecommendationTracks) return

            if (loader.css("display") === "none") {
                var elements = $("#history-tracks, #recommendation-tracks").find("[data-id]")
                if (elements.length > 0) {
                    loader.fadeIn(150)
                    var randomElement = elements.eq(Math.floor(Math.random() * elements.length))
                    var dataId = randomElement.data("id")
                    player.send({
                        op: "getRecommendation",
                        trackId: dataId,
                        callback: "main-page",
                    })
                }
            }
        }
    })

    $(".queue-container .scrollbar").on("scroll", function () {
        let currentScrollTop = $(this).scrollTop()
        let isScrollingUp = currentScrollTop < lastQueueScrollTop

        $("#queue-scroll-to-top").toggleClass("active", isScrollingUp && currentScrollTop > 0)

        lastQueueScrollTop = currentScrollTop
    })

    $(document).on("input", ".modal-container input", function () {
        if ($(this).val() !== "") {
            $(this).closest(".section").removeClass("error")
            $(this).closest(".section").find(".error-msg").text("")
        }
    })

    // Issue #18: adding / removing a DJ user (saved with the changes bar).
    const currentDjUsers = () => [...(player.modifySettings.dj_users || player.currentSettings?.settings?.dj_users || [])].map(String)
    $(document).on("change", ".dj-users .dj-user-add", function () {
        const id = $(this).val()
        if (!id) return
        const ids = currentDjUsers()
        if (!ids.includes(id)) ids.push(id)
        djUsersChanged(player, $(this).closest(".dj-users"), ids)
    })
    $(document).on("click", ".dj-users .dj-user-remove", function () {
        const id = String($(this).closest(".dj-user-chip").attr("data-user-id"))
        djUsersChanged(player, $(this).closest(".dj-users"), currentDjUsers().filter((x) => x !== id))
    })

    $(document).on("input propertychange change", ".settings-row [data-id]", function () {
        const dataId = $(this).attr("data-id")
        const pageContainerId = $(this).closest(".sections").attr("id")
        let value

        if ($(this).is(":checkbox")) {
            value = $(this).is(":checked")
        } else if ($(this).is("select")) {
            value = $(this).find("option:selected").val()
        } else {
            value = $(this).val() || $(this).text()
        }

        switch (true) {
            case pageContainerId.startsWith("server-page"):
                if (player.currentSettings.settings[dataId] !== value) {
                    player.modifySettings[dataId] = value

                    $(".changes-bar").addClass("show")
                }
                break
            case pageContainerId.startsWith("user-settings-page"):
                $("html").toggleClass("light-theme", !value)
                localStorage.setItem("theme", !value ? "light" : "dark")
                break
        }
    })

    $("#search-query").on("input", function () {
        clearTimeout(typingTimer)
        $("#search-loader").fadeIn(200)
        // Local override (local-patches.md Patch 24): a pasted link is
        // already complete, so search it right away instead of waiting out
        // the "done typing" delay meant for typed-in keywords.
        const isLink = /^\s*https?:\/\//i.test($(this).val())
        typingTimer = setTimeout(function () {
            let input = $("#search-query").val()
            if (input.replace(/\s+/g, "") != "") {
                player.send({
                    op: "getTracks",
                    query: input,
                    callback: "search-result-tracks",
                })
            } else {
                $("#search-loader").fadeOut(200)
                $(".search-result").fadeOut(200)
            }
        }, isLink ? 0 : doneTypingInterval)
    })

    $("#position-bar").change(function () {
        player.seekTo(($(this).val() / 500) * player.currentTrack?.length)
    })

    $("#volume-bar").change(function () {
        player.isAdjustingVolume = false
        // Patch 16: updateVolume has no DJ/vote gating at all (open to
        // every member - see Patch 8), so this is always safe to confirm
        // immediately rather than waiting on the round trip. The slider's
        // own position already moves live via the "input" handler below;
        // this just keeps player.volume itself in sync right away too.
        const volume = Number($(this).val())
        updateVolumeIndicator(volume, false)
        player.volume = volume
        player.send({ op: "updateVolume", volume: volume })
    })

    $("#position-bar").on("input", function () {
        if (player.timer.isRunning) {
            player.timer.stop()
        }
        if (player.currentTrack) {
            let progress = $(this).val() / 500
            $(this).css("background", `linear-gradient(to right, var(--primary) ${progress * 100}%, var(--text-muted) ${progress * 100}%)`)
            player.startTime.text(msToReadableTime(progress * player.currentTrack?.length))
        }
    })

    // Patch 42: the speaker icon next to the volume slider mutes/unmutes the
    // bot (it had no click handler). Mute doesn't save 0 as the server's
    // volume, so unmute - from here or Discord's mute button - restores it.
    // `volume` is sent too, so an older bot without mute support still does
    // the right thing.
    $(document).on("click", ".volume-control + .btn", function () {
        const current = Number(player.volume) || 0
        if (current > 0) {
            player.volumeBeforeMute = current
            player.volume = 0
            player.updateVolumeView(0)
            player.send({ op: "updateVolume", mute: true, volume: 0 })
        } else {
            player.send({ op: "updateVolume", mute: false, volume: player.volumeBeforeMute || 50 })
        }
    })

    $("#volume-bar").on("input", function () {
        // Patch 27: show the number while dragging; the fill is relative to
        // the slider's max, not assumed to be 100.
        player.isAdjustingVolume = true
        const value = Number($(this).val())
        const progress = (value / (Number($(this).attr("max")) || 100)) * 100
        $(this).css("background", `linear-gradient(to right, var(--primary) ${progress}%, var(--text-muted) ${progress}%)`)
        updateVolumeIndicator(value, true)
    })

    $(document).on("click", function (e) {
        const $target = $(e.target)

        if ($target.closest("#search-query").length) {
            e.stopPropagation()

            if (player.searchList.length) {
                $(".search-result").fadeIn(200)
            }
            return
        }

        $(".search-result").fadeOut()
        removeContextMenu()

        const panels = ["effect-panel", "inbox-panel", "user-menu"]
        panels.forEach((panelId) => {
            if (!$target.closest(`#${panelId}`).length && !$target.closest(`#toggle-${panelId}`).length) {
                $(`#${panelId}`).removeClass("active")
            }
        })

        if (!$target.closest(".select-container").length) {
            $(".select-container .options").hide()
            $(".select-container .material-symbols-outlined").removeClass("rotate")
        }

        const $menuContainer = $target.closest(".menu-container")
        if ($menuContainer.length) {
            if ($target.closest(".bot-selection").length) {
                const $bot = $target.closest(".option")
                if ($bot.length) {
                    player.updateSelectedBot($bot.data("id"))
                }
                return
            }

            const $btn = $target.closest(".menu-btn")
            if ($btn.length) {
                let pageName = $btn.attr("id").replace("menu-", "")
                if (pageName == "settings-page") {
                    return build_server_page()
                }

                if (pageName == "explore-page") {
                    return buildExplorePage()
                }

                if (pageName == "cantus-page") {
                    return openCantusPage(player)
                }

                if (pageName == "full-history-page") {
                    return openFullHistory(player, player.fullHistory?.scope || "user")
                }

                if (pageName == "create-playlist") {
                    if (player.selectedBot == undefined) {
                        return player.tm.showToast("error", localeTexts.errors.noPlayerError)
                    }
                    return $("html").append(
                        buildModalHtml({
                            type: "createPlaylist",
                            color: "",
                            dataOptions: {},
                            header: {
                                icon: "queue_music",
                                title: localeTexts.playlist.create.title,
                                description: localeTexts.playlist.create.description,
                            },
                            fields: {
                                playlistName: {
                                    title: localeTexts.playlist.variable.name,
                                    placeholder: localeTexts.playlist.variable.namePlaceholder,
                                    inputType: "text",
                                    maxLength: 20,
                                    disable: false,
                                },
                                playlistType: {
                                    title: localeTexts.playlist.variable.type,
                                    default: "standard",
                                    options: {
                                        standard: {
                                            title: localeTexts.playlist.variable.standard,
                                            triggerClass: [],
                                        },
                                        online: {
                                            title: localeTexts.playlist.variable.online,
                                            triggerClass: ["playlistUrl"],
                                        },
                                    },
                                    inputType: "dropdown",
                                    disable: false,
                                },
                                playlistUrl: {
                                    title: localeTexts.playlist.variable.url,
                                    placeholder: localeTexts.playlist.variable.urlPlaceholder,
                                    inputType: "text",
                                    maxLength: 150,
                                    disable: true,
                                },
                            },
                            footer: {
                                submit: {
                                    text: localeTexts.playlist.variable.create,
                                    color: "",
                                },
                            },
                        })
                    )
                }

                if (!pageName.startsWith("playlist-page")) {
                    return changePage(pageName)
                }

                openUserPlaylist($btn.data("id"))
            }
            return
        }

        if ($target.closest("#search-result-tracks").length) {
            const $trackRow = $target.closest(".track-row")
            if ($trackRow.length) {
                const trackNumber = $trackRow.index()
                const track = player.searchList[trackNumber]
                if (track) {
                    player.send({
                        op: "addTracks",
                        tracks: [track],
                        type: "addToQueue",
                    })
                }
            }
        }

        const $card = $target.closest(".card")
        if ($card.length) {
            const cardId = $card.data("id")
            const cardType = $card.data("type")
            const clickedBtn = $target.hasClass("material-symbols-outlined")

            if (cardType == "track") {
                if (clickedBtn) {
                    player.send({
                        op: "addTracks",
                        tracks: [cardId],
                        type: "addToQueue",
                    })
                } else {
                    buildTrackPage(cardId)
                }
            } else if (cardType == "playlist") {
                const href = $card.data("href")

                if (clickedBtn) {
                    player.send({
                        op: "searchAndPlay",
                        query: href,
                        type: "addToQueue",
                    })
                } else {
                    openOnlinePlaylist({
                        id: cardId,
                        href: href,
                        name: $card.find(".title").text(),
                        description: $card.find(".description").text(),
                        thumbnail: $card.find("img").attr("src"),
                        type: "playlist",
                    })
                }
            }
            return
        }

        // Patch 46: the Cantus tab.
        if ($target.closest("#cantus-page").length) {
            if ($target.closest("#cantus-open-settings").length) {
                changePage("user-settings-page")
                return player.send({ op: "cantusStatus" })
            }
            const $tab = $target.closest(".ct-tab")
            if ($tab.length) {
                player.cantusTab.playlist = null
                return openCantusPage(player, $tab.data("tab"))
            }
            if ($target.closest("#cantus-load-more").length) return requestCantusSongs(player, true)
            if ($target.closest("#cantus-playlist-back").length) {
                player.cantusTab.playlist = null
                return showCantusTab(player)
            }
            if ($target.closest("#cantus-playlist-play").length) {
                const ids = $("#cantus-playlist-songs .track-row").map(function () { return $(this).data("id") }).get()
                return ids.length && player.send({ op: "addTracks", tracks: ids, type: "addToQueue" })
            }
            const $list = $target.closest(".ct-playlist-row")
            if ($list.length) {
                player.cantusTab.playlist = String($list.data("playlist"))
                $("#cantus-playlist-name").text($list.find(".title").text())
                $("#cantus-playlist-songs").empty()
                $("#cantus-loader").show()
                showCantusTab(player)
                return player.send({ op: "cantusPlaylist", playlistId: player.cantusTab.playlist })
            }
            const $track = $target.closest(".track-row")
            if ($track.length) {
                const options = { selectedTrackId: $track.data("id") }
                if ($target.is("span.material-symbols-outlined")) return buildContextMenu(e, ["playNow", "playNext", "addToQueue", "playlistAddTrack", "getLyrics"], options)
                return player.send({ op: "addTracks", tracks: [options.selectedTrackId], type: "addToQueue" })
            }
            return
        }

        // Patch 45: Full history - tabs, "Load more", click a song to add it.
        if ($target.closest("#full-history-page").length) {
            const $tab = $target.closest(".fh-tab")
            if ($tab.length) return openFullHistory(player, $tab.data("scope"))
            if ($target.closest("#full-history-load-more").length) return requestFullHistory(player, true)
            const $track = $target.closest(".track-row")
            if ($track.length) {
                const options = { selectedTrackId: $track.data("id") }
                if ($target.is("span.material-symbols-outlined")) return buildContextMenu(e, HISTORY_MENU, options)
                return player.send({ op: "addTracks", tracks: [options.selectedTrackId], type: "addToQueue" })
            }
            return
        }

        if ($target.closest('[id^="track-page"]').length) {
            const options = {
                selectedTrackId: $target.closest(".sections").data("id"),
            }

            if ($target.hasClass("track-more")) {
                buildContextMenu(e, ["playNow", "playNext", "addToQueue", "getLyrics", "playlistAddTrack", "copyLink"], options)
            } else if ($target.hasClass("track-play")) {
                if (options.selectedTrackId != undefined) {
                    player.send({
                        op: "addTracks",
                        tracks: [options.selectedTrackId],
                        type: "addToQueue",
                    })
                }
            }
            return
        }

        const $playlistContainer = $target.closest('[id^="playlist-page"]')
        if ($playlistContainer.length) {
            const playlistType = $playlistContainer.data("type")
            const selectedPlaylistId = $playlistContainer.data("id")

            if ($target.hasClass("playlist-play")) {
                const tracks = $playlistContainer
                    .find(".track-row")
                    .map(function () {
                        return $(this).data("id")
                    })
                    .get()
                return player.send({
                    op: "addTracks",
                    tracks: tracks,
                    type: "addToQueue",
                })
            }

            if ($target.hasClass("playlist-more")) {
                return playlistType === "playlist"
                    ? buildContextMenu(e, ["playlistShuffle"], {
                          selectedPlaylistId,
                      })
                    : buildContextMenu(e, ["playlistShuffle", "playlistRename", "playlistRemove"], { selectedPlaylistId })
            }

            const $track = $target.closest(".track-row")
            if ($track.length) {
                const options = {
                    selectedTrackId: $track.data("id"),
                    selectedTrackIndex: $track.index(".track-rows .track-row"),
                    selectedPlaylistId,
                }

                if ($target.is("span")) {
                    if (playlistType == "playlist" || ["link", "share"].includes(player.playlists[options.selectedPlaylistId]?.type)) {
                        return buildContextMenu(e, ["playNow", "playNext", "addToQueue", "getRecommendation", "getLyrics", "playlistAddTrack", "copyLink"], options)
                    } else {
                        return buildContextMenu(
                            e,
                            ["playNow", "playNext", "addToQueue", "playlistRemoveTrack", "getRecommendation", "getLyrics", "playlistAddTrack", "copyLink"],
                            options
                        )
                    }
                } else {
                    player.send({
                        op: "addTracks",
                        tracks: [options.selectedTrackId],
                        type: "addToQueue",
                    })
                }
            }
            return
        }

        const $btn = $target.closest('[id$="-btn"]')
        if ($btn.length) {
            let btnName = $btn.attr("id").replace("-btn", "")
            let currentTrack = player.currentTrack
            switch (btnName) {
                case "menu-bar":
                    let $menuContainer = $(".menu-container")
                    $menuContainer.toggleClass("hide")
                    localStorage.setItem("menuView", $menuContainer.hasClass("hide"))
                    break

                case "back-page":
                    backToLastPage()
                    break

                case "like":
                    if (currentTrack != undefined) {
                        if ($target.hasClass("filled")) {
                            player.send({
                                op: "updatePlaylist",
                                type: "removeTrack",
                                playlistId: "200",
                                trackPosition: player.playlists["200"]?.tracks.indexOf(currentTrack.trackId),
                                trackId: currentTrack.trackId,
                            })
                        } else {
                            player.send({
                                op: "updatePlaylist",
                                type: "addTrack",
                                playlistId: "200",
                                trackId: currentTrack.trackId,
                            })
                        }
                    }
                    break

                case "play-pause":
                    player.togglePause()
                    break

                case "skip":
                    player.skipTo()
                    break

                case "back":
                    player.backTo()
                    break

                case "repeat":
                    player.repeatMode()
                    break

                case "shuffle":
                    player.shuffle()
                    break

                case "rewind":
                    player.seekTo(player.currentPosition - 10000)
                    break

                case "forward":
                    player.seekTo(player.currentPosition + 10000)
                    break

                case "clear-queue":
                    player.send({ op: "clearQueue", queueType: "queue" })
                    break

                case "shuffle-queue":  // Patch 41: button in the queue panel
                    player.shuffle()
                    break

                case "clear-history-queue":
                    player.send({ op: "clearQueue", queueType: "history" })
                    break

                case "add-all-tracks":
                    player.send({
                        op: "addTracks",
                        tracks: player.searchList,
                        type: "addToQueue",
                    })
                    break

                case "reload-settings-page":
                    build_server_page()
                    break

                case "autoplay":
                    const status = !player.autoplay
                    player.send({ op: "toggleAutoplay", status })
                    break

                case "load-settings-page":
                    changePage("user-settings-page")
                    player.send({ op: "cantusStatus" }) // Patch 46
                    break

                default:
                    break
            }
            return
        }

        if ($target.closest(".undo-clear").length) {  // Issue #22: in the "Cleared" pop-up
            $target.closest(".undo-clear").remove()
            return player.send({ op: "restoreQueue" })
        }

        const $queueContainer = $target.closest(".queue-container")
        if ($queueContainer.length) {
            if ($target.closest("#queue-scroll-to-top").length) {
                return $queueContainer.find(".scrollbar").animate({ scrollTop: 0 }, "slow")
            } else if ($target.closest("#now-playing-section").length) {
                if ($target.closest(".track") && $target.is("span")) {
                    const options = {
                        selectedTrackId: player.currentTrack.trackId,
                    }
                    buildContextMenu(e, ["getRecommendation", "getLyrics", "playlistAddTrack", "copyLink"], options)
                }
            } else if ($target.closest("#queue").length) {
                let $track = $target.closest(".track")
                if ($track.length) {
                    const options = {
                        selectedTrackId: $track.data("id"),
                        selectedTrackIndex: $track.index("#queue .track") + 1,
                        selectedList: "queue",  // Issue #7: see Player.refreshOpenTrackMenu
                    }
                    if ($target.is("span")) {
                        return buildContextMenu(e, ["skipTo", "moveTop", "moveEnd", "removeTrack", "getRecommendation", "getLyrics", "playlistAddTrack", "copyLink"], options)
                    }
                    // Issue #6: keepQueue - for a normal member the bot moves the
                    // song to the top and plays it instead of jumping past the rest.
                    player.skipTo(options.selectedTrackIndex, true)
                }
            } else if ($target.closest("#undo-clear-note").length) {
                return player.send({ op: "restoreQueue" })
            } else if ($target.closest("#cleared-queue").length) {
                // Issue #22: Restore puts all of them back; a click on one
                // song adds just that one, like a song in the history.
                if ($target.closest("#restore-queue").length) {
                    return player.send({ op: "restoreQueue" })
                }
                if ($target.closest("#cleared-toggle-all").length) {
                    player.showAllCleared = !player.showAllCleared
                    return player.updateClearedView()
                }
                const $track = $target.closest(".track")
                if ($track.length) {
                    if ($target.is("span")) {
                        return buildContextMenu(e, CLEARED_MENU, { selectedTrackId: $track.data("id") })
                    }
                    player.send({ op: "addTracks", tracks: [$track.data("id")], type: "addToQueue" })
                }
            } else if ($target.closest("#history-queue").length) {
                let $track = $target.closest(".track")
                if ($track.length) {
                    // Patch 39: the now-playing card isn't part of the bot's
                    // history - it's excluded from the "back to" numbering,
                    // and clicking it doesn't restart the song.
                    const isNowPlaying = $track.hasClass("history-now-playing")
                    const options = {
                        selectedTrackId: $track.data("id"),
                        selectedTrackIndex: $track.index("#history-queue .track:not(.history-now-playing)") + 1,
                        selectedList: "history",
                    }
                    if ($target.is("span")) {
                        return buildContextMenu(e, isNowPlaying ? ["getRecommendation", "getLyrics", "playlistAddTrack", "copyLink"] : HISTORY_MENU, options)
                    }
                    // Patch 40: clicking a played song re-adds it at the end of
                    // the queue (it used to rewind the queue to it - still in
                    // the ... menu as "Back to").
                    if (!isNowPlaying) {
                        player.send({ op: "addTracks", tracks: [options.selectedTrackId], type: "addToQueue" })
                    }
                }
            }
        }

        if ($target.closest("#settings-page").length) {
            const $targetSettings = $target.closest(".server-card")
            const guildId = $targetSettings.data("id")

            if ($targetSettings.hasClass("access-server-settings")) {
                openServerPage(guildId)
            }
            return
        }

        const $settingsContainer = $target.closest('[id^="server-page-"]')
        if ($settingsContainer.length) {
            let $selectContainer = $target.closest(".select-container")
            if ($selectContainer.length) {
                const $option = $target.closest(".option")
                if ($option.length) {
                    const selectedValue = $option.text()
                    const $selectedContainer = $selectContainer.find(".selected-container").find("p")

                    $selectedContainer.text(selectedValue)

                    $selectContainer.find(".options").toggle()
                    $selectContainer.find(".material-symbols-outlined").toggleClass("rotate")

                    const dataId = $selectedContainer.data("id")
                    if (player.currentSettings.settings[dataId] !== selectedValue) {
                        player.modifySettings[dataId] = selectedValue
                        $(".changes-bar").addClass("show")
                    }
                } else {
                    e.stopPropagation()
                    $selectContainer.find(".options").toggle()
                    $selectContainer.find(".material-symbols-outlined").toggleClass("rotate")
                }
            }
        }

        const $changesBar = $target.closest(".changes-bar")
        if ($changesBar.length) {
            if ($target.hasClass("reset")) {
                $changesBar.removeClass("show")
                setTimeout(function () {
                    methods.getSettings(player, player.currentSettings)
                }, 600)
            } else if ($target.hasClass("submit")) {
                $changesBar.removeClass("show")
                setTimeout(function () {
                    player.send({
                        op: "updateSettings",
                        settings: player.modifySettings,
                        guildId: player.currentSettings.guild.id,
                    })
                    if (player.modifySettings.dj_users && player.currentSettings.settings) {
                        player.currentSettings.settings.dj_users = player.modifySettings.dj_users
                    }
                    player.currentSettings = {
                        ...player.currentSettings,
                        ...player.modifySettings,
                    }
                    player.modifySettings = {}
                }, 600)
            }
            return
        }

        if ($target.closest('[id^="focus-"]').length) {
            let focusName = $target.attr("id").replace("focus-", "")
            $(`#${focusName}`).focus()
            return
        }

        const $togglePanel = $target.closest('[id^="toggle-"]')
        if ($togglePanel.length) {
            const targetPanelId = $togglePanel.attr("id").replace("toggle-", "")
            switch (targetPanelId) {
                case "history-list":
                    const $playNextSection = $("#play-next-section")
                    const $historySection = $("#history-section")
                    const isHistoryQueueInvisible = !$historySection.is(":visible")

                    player.updateClearedNote(isHistoryQueueInvisible)

                    // Patch 38: always toggle. It used to do nothing at all until
                    // a song had played (e.g. right after joining a new
                    // server); an empty history now says so instead.
                    if (isHistoryQueueInvisible) {
                        $playNextSection.fadeOut(200, () => {
                            $historySection.fadeIn(200)
                        })
                    } else {
                        $historySection.fadeOut(200, () => {
                            if (player.queue.length > player.upcomingStart()) {
                                $playNextSection.fadeIn(200)
                            }
                        })
                    }
                    break

                case "queue-view":
                case "queue-view2":
                    toggleQueueView()
                    break

                default:
                    $(`#${targetPanelId}`).toggleClass("active")
                    break
            }
            return
        }

        const $modal = $target.closest(".modal-background")
        if ($modal.length) {
            if (!$target.closest(".modal-container").length || $target.hasClass("close")) {
                return closeAllModals()
            }

            const $selectContainer = $target.closest(".select-container")
            if ($selectContainer.length) {
                const $option = $target.closest(".option")

                if ($option.length) {
                    // Handle option selection
                    const selectedId = $option.data("id")
                    const selectedValue = $option.text()
                    const selectedTriggerClass = $option.data("trigger").split(",")
                    const $selectedContainer = $selectContainer.find(".selected-container")

                    $modal.find('[data-type="canTrigger"]').hide()
                    selectedTriggerClass.forEach((id) => {
                        $modal.find(`.section[data-id="${id}"]`).show()
                    })

                    $selectedContainer.find("p").text(selectedValue)
                    $selectedContainer.attr("data-value", selectedId)

                    $selectContainer.find(".options").toggle()
                    $selectContainer.find(".material-symbols-outlined").toggleClass("rotate")
                } else {
                    // Toggle options dropdown
                    e.stopPropagation()
                    $selectContainer.find(".options").toggle()
                    $selectContainer.find(".material-symbols-outlined").toggleClass("rotate")
                }
                return
            }

            if ($target.hasClass("submit")) {
                const modalType = $modal.data("id")
                const playlistId = $modal.data("playlist-id")
                const result = $modal
                    .find('[data-id^="field-"]')
                    .map(function () {
                        const key = $(this).data("id").replace("field-", "")
                        const value = $(this).attr("data-value") ?? $(this).val()
                        return { [key]: value }
                    })
                    .get()
                    .reduce((acc, obj) => Object.assign(acc, obj), {})

                switch (modalType) {
                    case "createPlaylist":
                        return player.send({
                            op: "updatePlaylist",
                            type: "createPlaylist",
                            playlistName: result.playlistName,
                            playlistUrl: result.playlistType == "online" ? result.playlistUrl : "",
                        })

                    case "renamePlaylist":
                        return player.send(
                            (op = {
                                op: "updatePlaylist",
                                type: "renamePlaylist",
                                name: result.playlistName,
                                playlistId: playlistId,
                            })
                        )

                    case "deletePlaylist":
                        return player.send(
                            (op = {
                                op: "updatePlaylist",
                                type: "removePlaylist",
                                playlistId: playlistId,
                            })
                        )
                }
            }
            return
        }

        if ($target.closest("#inbox-panel .message .action").length) {
            const isAccept = $target.hasClass("accept")
            player.send({
                op: "updatePlaylist",
                type: "updateInbox",
                referId: $target.closest(".message").data("id"),
                accept: isAccept,
            })
            return
        }

        if ($target.closest("#effect-panel .options .option").length) {
            if (!player.availableFilters.length) return

            let effectName = $target.closest(".option").data("id")
            if (effectName === "none") {
                player.send({ op: "updateFilter", type: "reset" })
            } else {
                const $option = $target.closest(".option")
                player.send({
                    op: "updateFilter",
                    type: $option.hasClass("active") ? "remove" : "add",
                    tag: effectName,
                })
            }
        }

        const $userSettingsContainer = $target.closest("#user-settings-page")
        if ($userSettingsContainer.length) {
            // Patch 46: Cantus connect / disconnect. The token field is
            // cleared as soon as it's sent; it's never filled back in.
            if ($target.closest("#cantus-save").length) {
                // Issue #2: one connect code (or a bare token). Sent once, then
                // cleared - never filled back in.
                const code = $("#cantus-code").val().trim()
                const server = $("#cantus-server-row").is(":visible") ? $("#cantus-server").val().trim() : ""
                $("#cantus-code").val("")
                $("#cantus-message").removeClass("error").text("Checking…")
                return player.send({ op: "cantusSave", code, server })
            }
            if ($target.is("#cantus-search-too")) {  // Issue #15
                $("#cantus-message").removeClass("error").text("Saving…")
                return player.send({ op: "cantusSearchToo", enabled: $target.is(":checked") })
            }
            if ($target.closest("#cantus-disconnect").length) {
                $("#cantus-message").removeClass("error").text("Disconnecting…")
                return player.send({ op: "cantusDisconnect" })
            }

            const $selectContainer = $target.closest(".select-container")
            if ($selectContainer.length) {
                const $option = $target.closest(".option")
                if (!$option.length) {
                    e.stopPropagation()
                    $selectContainer.find(".options").toggle()
                    $selectContainer.find(".material-symbols-outlined").toggleClass("rotate")
                    return
                }
            }

            const $colorSelectContainer = $target.closest(".color-select-container")
            if ($colorSelectContainer && $colorSelectContainer.length) {
                const $colorOption = $target.closest(".color")
                if ($colorOption && $colorOption.length) {
                    const color = $colorOption.data("id")
                    updatePrimaryColor(color)
                    localStorage.setItem("primaryColor", color)
                }
            }
        }
    })

    $(document).on("click", "[id^='context-']", function (event) {
        if (event.target.classList.contains("blocked")) return

        const id = $(this).attr("id")
        const options = $(".context-menu").data()

        let op = {}
        switch (id) {
            case "context-play-now":
                op = {
                    op: "addTracks",
                    tracks: [options.selectedtrackid],
                    type: "forcePlay",
                }
                break
            case "context-play-next":
                op = {
                    op: "addTracks",
                    tracks: [options.selectedtrackid],
                    type: "addNext",
                }
                break
            case "context-play-add-to-queue":
                op = {
                    op: "addTracks",
                    tracks: [options.selectedtrackid],
                    type: "addToQueue",
                }
                break
            case "context-skip-to":
                player.skipTo(options.selectedtrackindex)
                return
            case "context-back-to":
                player.backTo(options.selectedtrackindex)
                return
            case "context-remove-track":
                op = {
                    op: "removeTrack",
                    index: options.selectedtrackindex,
                    trackId: options.selectedtrackid,
                }
                break
            case "context-move-top":
                op = {
                    op: "moveTrack",
                    index: options.selectedtrackindex,
                    newIndex: 1,
                }
                break
            case "context-move-bottom":
                op = {
                    op: "moveTrack",
                    index: options.selectedtrackindex,
                    newIndex: player.queue.length + 1,
                }
                break
            case "context-copy-link":
                let text
                if (options?.selectedtrackid) {
                    const track = decode(options.selectedtrackid)
                    text = track?.uri
                } else if (options?.selectedplaylisthref) {
                    text = options?.selectedplaylisthref
                }
                navigator.clipboard.writeText(text)
                player.tm.showToast("success", localeTexts.copyLink)
                return
            case "context-playlist-play-shuffle":
                var $playlistContainer = $(`#playlist-page-${options.selectedplaylistid}`)
                if ($playlistContainer.length) {
                    const tempTracks = $playlistContainer
                        .find(".track-row")
                        .map(function () {
                            return $(this).data("id")
                        })
                        .get()

                    if (tempTracks.length) {
                        shuffleArray(tempTracks)
                        op = {
                            op: "addTracks",
                            tracks: tempTracks,
                            type: "addToQueue",
                        }
                    }
                }
                break
            case "context-get-recommendation":
                buildTrackPage(options.selectedtrackid)
                break
            case "context-get-lyrics":
                openLyricsPage(options.selectedtrackid)
                break
            case "context-playlist-remove-track":
                op = {
                    op: "updatePlaylist",
                    type: "removeTrack",
                    playlistId: options.selectedplaylistid,
                    trackPosition: options.selectedtrackindex,
                    trackId: options.selectedtrackid,
                }
                break
            case "context-playlist-rename":
                if (player.selectedBot == undefined) {
                    return player.tm.showToast("error", localeTexts.errors.noPlayerError)
                }
                $("html").append(
                    buildModalHtml({
                        type: "renamePlaylist",
                        color: "",
                        dataOptions: {
                            "playlist-id": options.selectedplaylistid,
                        },
                        header: {
                            icon: "bookmark",
                            title: localeTexts.playlist.rename.title,
                            description: localeTexts.playlist.rename.description,
                        },
                        fields: {
                            playlistName: {
                                title: localeTexts.playlist.variable.name,
                                placeholder: localeTexts.playlist.variable.namePlaceholder,
                                inputType: "text",
                                maxLength: 20,
                                disable: false,
                            },
                        },
                        footer: {
                            submit: {
                                text: localeTexts.confirm,
                                color: "",
                            },
                        },
                    })
                )
                break
            case "context-playlist-remove":
                if (player.selectedBot == undefined) {
                    return player.tm.showToast("error", localeTexts.errors.noPlayerError)
                }
                $("html").append(
                    buildModalHtml({
                        type: "deletePlaylist",
                        color: "red",
                        dataOptions: {
                            "playlist-id": options.selectedplaylistid,
                        },
                        header: {
                            icon: "playlist_remove",
                            title: localeTexts.playlist.delete.title,
                            description: localeTexts.playlist.delete.description,
                        },
                        fields: {},
                        footer: {
                            submit: {
                                text: localeTexts.playlist.variable.delete,
                                color: "red",
                            },
                        },
                    })
                )
                break
            case "context-playlist-create":
                if (player.selectedBot == undefined) {
                    return player.tm.showToast("error", localeTexts.errors.noPlayerError)
                }
                op = {
                    op: "updatePlaylist",
                    type: "createPlaylist",
                    playlistName: `link-${options.selectedplaylisthref.slice(-5)}`,
                    playlistUrl: options.selectedplaylisthref,
                }
                break
        }

        if (id.startsWith("context-playlist-add-track")) {
            let playlist_id = $(this).data("id")
            op = {
                op: "updatePlaylist",
                type: "addTrack",
                playlistId: playlist_id,
                trackId: options.selectedtrackid,
            }
        }
        if (op) {
            player.send(op)
        }
    })

    $(document).on("contextmenu", function (e) {
        const $target = $(e.target)
        let options = {}
        let menuItems = []

        // Handle different cases based on the target
        var $card = $target.closest(".card")
        if ($card.length) {
            // Case: Right-click on ".card"
            const cardId = $card.data("id")
            const cardType = $card.data("type")

            if (cardType == "track") {
                options = { selectedTrackId: cardId }
                menuItems = ["playNow", "playNext", "addToQueue", "getRecommendation", "getLyrics", "playlistAddTrack", "copyLink"]
            } else if (cardType == "playlist") {
                options = { selectedplaylisthref: $card.data("href") }
                menuItems = ["addToQueue", "playlistCreate", "copyLink"]
            }
        } else if ($target.closest("#search-result-tracks .track-row").length) {
            // Case: Right-click on "#search-result-tracks .track-row"
            const trackNumber = $target.closest(".track-row").index()
            const selectedTrackId = player.searchList[trackNumber]
            options = { selectedTrackId }
            menuItems = ["playNow", "playNext", "addToQueue", "getRecommendation", "getLyrics", "playlistAddTrack", "copyLink"]
        } else if ($target.closest('[id^="playlist-page"] .track-row').length) {
            // Case: Right-click on playlist-page ".track-row"
            const trackRow = $target.closest(".track-row")
            options = {
                selectedTrackId: trackRow.data("id"),
                selectedPlaylistId: trackRow.closest(".sections").data("id"),
                selectedTrackIndex: trackRow.index(".track-rows .track-row"),
            }

            const playlistType = player.playlists[options.selectedPlaylistId]?.type
            if (playlistType && !["link", "share"].includes(playlistType)) {
                menuItems = ["playNow", "playNext", "addToQueue", "playlistRemoveTrack", "getRecommendation", "getLyrics", "playlistAddTrack", "copyLink"]
            } else {
                menuItems = ["playNow", "playNext", "addToQueue", "getRecommendation", "getLyrics", "playlistAddTrack", "copyLink"]
            }
        } else if ($target.closest("#now-playing-section .track").length) {
            // Case: Right-click on "#now-playing-section .track"
            options = { selectedTrackId: player.currentTrack.trackId }
            menuItems = ["getRecommendation", "getLyrics", "playlistAddTrack", "copyLink"]
        } else if ($target.closest("#queue .track").length) {
            // Case: Right-click on "#queue .track"
            const track = $target.closest(".track")
            options = {
                selectedTrackId: track.data("id"),
                selectedTrackIndex: track.index("#queue .track") + 1,
                selectedList: "queue",
            }
            menuItems = ["skipTo", "moveTop", "moveEnd", "removeTrack", "getRecommendation", "getLyrics", "playlistAddTrack", "copyLink"]
        } else if ($target.closest("#cleared-queue .track").length) {
            options = { selectedTrackId: $target.closest(".track").data("id") }
            menuItems = CLEARED_MENU
        } else if ($target.closest("#history-queue .track").length) {
            // Case: Right-click on "#history-queue .track"
            const track = $target.closest(".track")
            options = {
                selectedTrackId: track.data("id"),
                selectedTrackIndex: track.index("#history-queue .track:not(.history-now-playing)") + 1,
                selectedList: "history",
            }
            menuItems = track.hasClass("history-now-playing")
                ? ["getRecommendation", "getLyrics", "playlistAddTrack", "copyLink"]
                : HISTORY_MENU
        }

        // If menu items were determined, prevent default and build the context menu
        if (menuItems.length > 0) {
            e.preventDefault()
            buildContextMenu(e, menuItems, options)
        }
    })

    function buildContextMenu(event, buttonNames, options) {
        // Patch 46: a Cantus song never offers "Copy link", and someone else's
        // Cantus song can't be queued again or saved by you.
        try {
            const t = options && options.selectedTrackId ? decode(options.selectedTrackId) : null
            if (isCantusTrack(t)) {
                const foreignOnly = ["playNow", "playNext", "addToQueue", "playlistAddTrack", "getRecommendation"]
                buttonNames = buttonNames.filter((n) => n !== "copyLink" && !(isForeignCantus(t, player.userId) && foreignOnly.includes(n)))
            }
        } catch (error) {}
        // Issue #9: anyone may remove from the queue - their own songs at
        // once, someone else's by vote (the bot's member_remove_track).
        const queuedTrack = options && options.selectedList === "queue" ? player.queue[player.upcomingStart() + options.selectedTrackIndex - 1] : null
        const ownTrack = !!queuedTrack && queuedTrack.requester?.userId === player.userId
        const removeText = player.isDJ || ownTrack ? localeTexts.context.removeFromQueue : (localeTexts.context.voteToRemove || "Vote to remove")
        const buttonActions = {
            playNow: createActionElement("play_arrow", localeTexts.context.playNow, "context-play-now"),
            playNext: createActionElement("redo", localeTexts.context.playNext, "context-play-next"),
            addToQueue: createActionElement("add_notes", localeTexts.context.addToQueue, "context-play-add-to-queue"),
            removeTrack: createActionElement("do_not_disturb_on", removeText, "context-remove-track", false, true),
            skipTo: createActionElement("skip_next", localeTexts.context.skipTo, "context-skip-to", options.selectedTrackIndex !== 1 || !player.isDJ),
            backTo: createActionElement("skip_previous", localeTexts.context.backTo, "context-back-to", options.selectedTrackIndex !== 1 || !player.isDJ),
            // Reordering (moveTop/moveEnd) is open to every member in the
            // channel, not just the DJ - see local-patches.md's Patch 8.
            moveTop: createActionElement("text_select_move_up", localeTexts.context.moveToTop, "context-move-top", options.selectedTrackIndex === 1),
            moveEnd: createActionElement(
                "text_select_move_down",
                localeTexts.context.moveToBottom,
                "context-move-bottom",
                options.selectedTrackId === player.queue.at(-1)?.trackId
            ),
            copyLink: createActionElement("content_copy", localeTexts.context.copyLink, "context-copy-link"),
            getRecommendation: createActionElement("thumb_up", localeTexts.context.recommendation, "context-get-recommendation"),
            getLyrics: createActionElement("lyrics", localeTexts.context.getLyrics, "context-get-lyrics"),
            playlistShuffle: createActionElement("shuffle", localeTexts.context.playShuffle, "context-playlist-play-shuffle"),
            playlistRemoveTrack: createActionElement("do_not_disturb_on", localeTexts.context.removeTrack, "context-playlist-remove-track", false, true),
            playlistRemove: createActionElement("playlist_remove", localeTexts.playlist.delete.title, "context-playlist-remove"),
            playlistRename: createActionElement("bookmark", localeTexts.playlist.rename.title, "context-playlist-rename"),
            playlistCreate: createActionElement("playlist_add", localeTexts.playlist.create.title, "context-playlist-create"),
            playlistAddTrack: createPlaylistAddTrackElement(),
        }

        var contextMenuHtml = ""
        buttonNames.forEach((btnName) => {
            const action = buttonActions[btnName]
            if (action) {
                contextMenuHtml += action
            }
        })

        showContextMenu(event, contextMenuHtml, options)
    }

    function createActionElement(icon, text, id, isBlocked = false, isAlert = false) {
        const blockedClass = isBlocked ? "blocked" : ""
        const alertClass = isAlert ? "alert" : ""
        return `<div class="row ${alertClass} ${blockedClass}" id="${id}">
                    <span class="material-symbols-outlined ${isBlocked ? "" : "filled"}">${icon}</span>
                    <p>${text}</p>
                </div>`
    }

    function createPlaylistAddTrackElement() {
        let html = `
            <div class="row">
                <div class="btn">
                    <div class="left">
                        <span class="material-symbols-outlined">playlist_add</span>
                        <p>${localeTexts.context.addToPlaylist}</p>
                    </div>
                    <span class="material-symbols-outlined">chevron_right</span>
                </div>
                <div class="sub-menu" id="select-playlist-sub-menu">`

        Object.entries(player.playlists).forEach(([key, value]) => {
            if (value.type === "playlist") {
                html += `<div class="row" id="context-playlist-add-track${key}" data-id="${key}">
                            <p>${value.name}</p>
                        </div>`
            }
        })

        html += `</div></div>`
        return html
    }

    function showContextMenu(e, contextMenuHtml, options) {
        e.preventDefault()
        e.stopPropagation()

        // Remove any existing context menu
        removeContextMenu()

        // Get the window and menu dimensions
        const winWidth = $(window).innerWidth(),
            winHeight = $(window).innerHeight()

        // Create the context menu container dynamically
        const contextMenu = $(`<div class="context-menu"></div>`).html(contextMenuHtml)

        // Append it to the body
        $("body").append(contextMenu)

        const cmWidth = contextMenu.outerWidth(),
            cmHeight = contextMenu.outerHeight()

        let x = e.pageX,
            y = e.pageY

        // Handle sub-menu positioning
        const subMenu = contextMenu.find(".row .sub-menu")
        if (subMenu.length) {
            const smWidth = subMenu.outerWidth() - 5
            if (x > winWidth - cmWidth - smWidth) {
                subMenu.css("left", `-${smWidth}px`)
            } else {
                subMenu.css("left", "")
                subMenu.css("right", `-${smWidth}px`)
            }
        }

        // Adjust position to stay within the viewport
        x = x > winWidth - cmWidth ? winWidth - cmWidth : x
        y = y > winHeight - cmHeight ? winHeight - cmHeight : y

        // Apply position and options
        contextMenu.css({
            left: `${x}px`,
            top: `${y}px`,
            opacity: 1,
            pointerEvents: "auto",
        })

        // Add data attributes from options
        if (options && typeof options === "object") {
            Object.entries(options).forEach(([key, value]) => {
                contextMenu.attr(`data-${key}`, value)
            })
        }

        // Attach scroll event listener to remove the menu on any scrollable container
        $("*").on("scroll.contextMenu", removeContextMenu)
    }

    // Patch 55 (#11): the pages below can be opened straight from a URL
    // (reload, Back/Forward), not just by clicking.
    let pageSeq = 0 // unique page ids (counting existing pages reused an id once one was closed)

    function openUserPlaylist(dataId) {
        const playlist = player.playlists?.[dataId]
        if (!playlist) return false

        const pageId = `playlist-page-${dataId}`
        if ($(`#${pageId}`).length > 0) {
            $(`#${pageId}`).replaceWith(buildPlaylistHtml(dataId, playlist, "user-playlist"))
            changePage(pageId, true, false)
            return true
        }

        $(".main-container").append(buildPlaylistHtml(dataId, playlist, "user-playlist"))
        changePage(pageId, true, false)

        if (playlist.tracks == undefined) {
            player.send({ op: "getPlaylist", playlistId: dataId })
        }
        return true
    }

    function openOnlinePlaylist(payload) {
        if (!payload?.id || !payload.href) return false
        const pageId = `playlist-page-${payload.id}`
        selectedPlaylistPayload = payload
        routeExtras[`playlist/${encodeURIComponent(payload.id)}`] = payload
        $(`#${pageId}`).remove()
        player.send({ op: "getTracks", query: payload.href, callback: pageId })
        $(".main-container").append(buildPlaylistHtml(payload.id, payload, payload.type))
        changePage(pageId, true)
        return true
    }

    function openLyricsPage(trackId) {
        const track = decode(trackId)
        if (!track) return false
        const pageId = `lyrics-page-${++pageSeq}`
        $(".main-container").append(buildLyricHtml(pageId, { title: track.title }))
        $(`#${pageId}`).attr("data-track", trackId)
        player.send({ op: "getLyrics", title: track.title, callback: pageId })
        changePage(pageId, true)
        return true
    }

    function openServerPage(guildId) {
        $(`#server-page-${guildId}`).remove()
        $(".main-container").append(buildSettingPageHtml(guildId, { fields: {} }))
        player.send({ op: "getSettings", guildId: guildId })
        changePage(`server-page-${guildId}`, true, false)
        return true
    }

    // Opens the page for a route that isn't on the page any more.
    function openRoute(route, extra) {
        const [kind, ...rest] = route.split("/")
        const arg = rest.length ? decodeURIComponent(rest.join("/")) : ""
        try {
            switch (kind) {
                case "explore": buildExplorePage(); return true
                case "history": openFullHistory(player, player.fullHistory?.scope || "user"); return true
                case "cantus": openCantusPage(player); return true
                case "servers": return arg ? openServerPage(arg) : (build_server_page(), true)
                case "settings": changePage("user-settings-page"); return true
                case "track": return arg ? (buildTrackPage(arg), true) : false
                case "lyrics": return arg ? openLyricsPage(arg) : false
                case "playlist": return openUserPlaylist(arg) || openOnlinePlaylist(extra || routeExtras[route])
            }
        } catch (e) {
            console.debug("Could not open", route, e)
        }
        return false
    }

    function showHome() {
        const { guild, user } = player.homeHas || {}
        changePage(guild === false && user === false ? "no-history-found" : "main-page")
    }

    function goHomeEntry() {
        history.replaceState({ dash: true, route: "", depth: 0 }, "", location.pathname + location.search)
        currentRouteDepth = 0
    }

    // Shows the page for a history entry (Back/Forward). The page you step
    // back out of is closed, as the back arrow always did.
    function showRoute(state) {
        const leaving = currentPageId
        const leavingDepth = currentRouteDepth
        const route = state.route || ""
        let shown = true
        routerBusy = true
        try {
            if (!route) {
                showHome()
            } else {
                const pageId = findPageForRoute(route)
                if (pageId) changePage(pageId)
                else shown = openRoute(route, state.extra)
            }
            if (!shown) showHome() // nothing to rebuild it from
        } finally {
            routerBusy = false
        }
        if (shown) currentRouteDepth = state.depth || 0
        else goHomeEntry()

        if (leaving && currentRouteDepth < leavingDepth && leaving !== currentPageId) {
            const i = pageStack.findIndex((p) => p.pageId === leaving)
            if (i >= 0) {
                const [p] = pageStack.splice(i, 1)
                if (p.removeAfterPop) $(`#${p.pageId}`).remove()
            }
        }
    }

    window.addEventListener("popstate", (e) => {
        removeContextMenu()
        closeAllModals()
        const route = routeFromHash()
        showRoute(e.state && e.state.dash ? e.state : { dash: true, route, depth: route ? currentRouteDepth + 1 : 0 })
    })

    // "#" links (e.g. Settings in the avatar menu) would add a bogus
    // history entry.
    $(document).on("click", 'a[href="#"]', (e) => e.preventDefault())

    // Reload, or opened from a link: once the bot has answered, reopen the
    // page in the URL with Home behind it, so Back still works.
    let routeRestored = false
    window.restoreRouteOnce = function () {
        if (routeRestored) return
        routeRestored = true
        routerReady = true
        const route = routeFromHash()
        const saved = history.state && history.state.dash && history.state.route === route ? history.state : null
        goHomeEntry()
        if (route && !openRoute(route, saved?.extra)) goHomeEntry()
    }

    function buildTrackPage(trackId) {
        let trackPageId = `track-page-${++pageSeq}`
        let decodedTrack = decode(trackId)

        $trackPageHtml = $(`<div class="sections" id="${trackPageId}" data-id="${trackId}">
            <div class="section">
                <div class="track-header">
                    <div class="left">
                        <img src="${decodedTrack.artworkUrl}" onerror="this.src='/static/img/notFound.png'" alt="">
                        <div class="track-info">
                            <p class="small">${localeTexts.track.track}</p>
                            <h1 class="large">${decodedTrack.title}</h1>
                            <p class="middle">${decodedTrack.author} • ${msToReadableTime(decodedTrack.length)}</p>
                        </div>
                    </div>
                    <div class="actions">
                        <span class="material-symbols-outlined filled clickable large track-play">play_circle</span>
                        <span class="material-symbols-outlined clickable middle track-more">more_horiz</span>
                    </div>
                </div>
            </div>

            <div class="section">
                <div class="header">
                    <div class="sub-title">
                        <p>${localeTexts.track.description}</p>
                        <h2>${localeTexts.track.title}</h2>
                    </div>
                </div>
                <div class="card-container recommendation-tracks">
                </div>
                <div class="center">
                    <div class="loader"></div>
                </div>
            </div>

            ${getFooterHtml()}
        </div>`)

        $(".main-container").append($trackPageHtml)
        $trackPageHtml.on("scroll", function () {
            let $trackPage = $(this)
            let loader = $trackPage.find(".loader")

            let totalTracks = $trackPage.find(".recommendation-tracks [data-id]").length

            if (totalTracks > maxRecommendationTracks) return

            if ($trackPage.scrollTop() + $trackPage.innerHeight() >= $trackPage[0].scrollHeight * 0.85) {
                if (loader.css("display") === "none") {
                    let recommendationTrack = $trackPage.find(".recommendation-tracks")
                    var elements = recommendationTrack.find("[data-id]")
                    if (elements.length > 0) {
                        loader.fadeIn(150)
                        var randomElement = elements.eq(Math.floor(Math.random() * elements.length))
                        var dataId = randomElement.data("id")
                        player.send({
                            op: "getRecommendation",
                            trackId: dataId,
                            callback: trackPageId,
                        })
                    }
                }
            }
        })

        player.send({
            op: "getRecommendation",
            trackId: trackId,
            callback: trackPageId,
            libraryFirst: true, // Issue #20: own Cantus songs by this artist on top
        })
        changePage(trackPageId, true)
    }

    function build_server_page() {
        $(".main-container").append(`
            <div class="sections" id="settings-page" style="display: none">
                <div class="section">
                    <div class="center">
                        <div class="loader"></div>
                    </div>
                </div>
            </div>`)
        player.send({ op: "getMutualGuilds" })
        changePage("settings-page", true)
    }

    function buildExplorePage() {
        // Patch 9: "Trending" used to always be one hardcoded YouTube Music
        // playlist regardless of server. It's now this server's own
        // most-played tracks, split into bot-searched ("top-tracks-bot")
        // and Discord-attachment ("top-tracks-upload") - see
        // getGuildTopTracks in methods.py / objects.js.
        if ($("#top-tracks-bot").has(".skeleton").length) {
            player.send({
                op: "getGuildTopTracks",
                guildId: player.guildId || undefined,
            })
        }
        changePage("explore-page", true, false)
    }

    // Patch 47: the header search (a stock template) also gets told it's not
    // a login field, so phones stop offering saved accounts there.
    $("#search-query").attr({ autocomplete: "off", autocapitalize: "off", autocorrect: "off", spellcheck: "false", name: "song-search", "data-1p-ignore": "", "data-lpignore": "true", "data-bwignore": "", "data-form-type": "other" })

    // Patch 46: the Cantus tab's search asks Cantus live as you type.
    let cantusSearchTimer = null
    $(document).on("input", "#cantus-search", function () {
        const query = $(this).val().trim()
        clearTimeout(cantusSearchTimer)
        cantusSearchTimer = setTimeout(() => {
            if (!player.cantusTab || player.cantusTab.query === query) return
            player.cantusTab.query = query
            requestCantusSongs(player, false)
        }, 300)
    })

    // --- Mobile Overlay Logic for Menu and Queue ---
    function isMobile() {
        return window.matchMedia("(max-width: 768px)").matches
    }

    function closeAllOverlays() {
        $(".menu-container").removeClass("hide")
        $(".menu-container").removeClass("active")
        $("#menu-overlay").hide()
        $(".queue-container").removeClass("close")
        $(".queue-container").removeClass("active")
        $("#queue-overlay").hide()
    }

    // Initially close overlays on mobile
    if (isMobile()) {
        $(".menu-container").removeClass("hide")
        $(".menu-container").removeClass("active")
        $("#menu-overlay").hide()
        $(".queue-container").removeClass("close")
        $(".queue-container").removeClass("active")
        $("#queue-overlay").hide()
    }

    // Menu toggle button (header menu button)
    $("#menu-bar-btn").on("click", function (e) {
        if (isMobile()) {
            e.stopPropagation()
            closeAllOverlays()
            $(".menu-container").addClass("active")
            $("#menu-overlay").show()
        }
    })

    $(".menu-container").on("click", ".menu-btn", function () {
        if (isMobile()) {
            closeAllOverlays()
        }
    })

    // Queue toggle button (controller queue button)
    $("#toggle-queue-view").on("click", function (e) {
        if (isMobile()) {
            e.stopPropagation()
            closeAllOverlays()
            $(".queue-container").addClass("active")
            $("#queue-overlay").show()
        }
    })

    // Clicking outside menu/queue closes overlays
    $(document).on("click touchstart", function (e) {
        if (!isMobile()) return
        const $target = $(e.target)

        // Close menu if clicking outside of menu and its toggle button, and menu is active
        if (!$target.closest(".menu-container").length && !$target.closest("#menu-bar-btn").length && $(".menu-container").hasClass("active")) {
            closeAllOverlays()
        }

        // Close queue if clicking outside of queue and its toggle button, and queue is active
        if (document.contains(e.target) && !$target.closest(".queue-container").length && !$target.closest("#toggle-queue-view").length && $(".queue-container").hasClass("active")) {  // contains: a tapped element may have been redrawn already (#22)
            closeAllOverlays()
        }
    })

    // On resize, close overlays if switching between mobile/desktop
    $(window).on("resize", function () {
        if (!isMobile()) {
            closeAllOverlays()
        }
    })

    // --- Audio cache manager (local addition - see docs/local-patches.md) ---

    $(document).on("click", "#cache-manager-link", function () {
        player.send({ op: "getCacheEntries", guildId: player.guildId })
    })

    $(document).on("click", ".cache-entry-delete", function () {
        const videoId = $(this).data("video-id")
        if (!videoId) return
        if (!confirm(`Delete ${videoId} from the cache?`)) return
        player.send({ op: "deleteCacheEntry", guildId: player.guildId, videoId: videoId })
    })
})
