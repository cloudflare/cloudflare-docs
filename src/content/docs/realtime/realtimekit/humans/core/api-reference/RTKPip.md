---
title: RTKPip
sidebar_position: 11
---

<!-- Auto Generated Below -->

## Modules

<dl>
<dt><a href="#module_RTKPip">RTKPip</a></dt>
<dd></dd>
</dl>

## Functions

<dl>
<dt><a href="#getInitials">getInitials()</a></dt>
<dd><p>Code from ui-kit. Same method used in the avatar component</p>
</dd>
</dl>

<a name="module_RTKPip"></a>


* [RTKPip](#module_RTKPip)
    * [.initComplete](#module_RTKPip+initComplete)
    * [.isActive](#module_RTKPip+isActive)
    * [.disable](#module_RTKPip+disable)
    * [.isSupported()](#module_RTKPip+isSupported) ⇒ <code>boolean</code>
    * [.init([options])](#module_RTKPip+init)
    * [.disableSource(source)](#module_RTKPip+disableSource)
    * [.addSource(id, element, enabled, [displayText])](#module_RTKPip+addSource)
    * [.updateSource(id, source)](#module_RTKPip+updateSource)
    * [.removeSource(id)](#module_RTKPip+removeSource)
    * [.removePinnedSource(id)](#module_RTKPip+removePinnedSource)
    * [.addScreenshareSource(id, element, enabled)](#module_RTKPip+addScreenshareSource)
    * [.enableScreenshareSource(source)](#module_RTKPip+enableScreenshareSource)
    * [.disableScreenshareSource(source)](#module_RTKPip+disableScreenshareSource)
    * [.removeScreenshareSource(id)](#module_RTKPip+removeScreenshareSource)
    * [.addLivestreamPlaybackSource(element)](#module_RTKPip+addLivestreamPlaybackSource)
    * [.removeLivestreamPlaybackSource()](#module_RTKPip+removeLivestreamPlaybackSource)
    * [.removeAllSources()](#module_RTKPip+removeAllSources)
    * [.enable()](#module_RTKPip+enable)

<a name="module_RTKPip+initComplete"></a>

### meeting.participants.pip.initComplete
Whether Picture-in-Picture is initialised, by `init()`, by `defaults.pip.autoInit`
or by `defaults.pip.autoEnable`.
While it is true, calling `init()` again changes nothing.

**Kind**: instance property of [<code>RTKPip</code>](#module_RTKPip)  
<a name="module_RTKPip+isActive"></a>

### meeting.participants.pip.isActive
Whether the Picture-in-Picture window is open and showing this meeting.
It is false while another video on the page is in Picture-in-Picture.

**Kind**: instance property of [<code>RTKPip</code>](#module_RTKPip)  
<a name="module_RTKPip+disable"></a>

### meeting.participants.pip.disable
Disable PiP

**Kind**: instance property of [<code>RTKPip</code>](#module_RTKPip)  
<a name="module_RTKPip+isSupported"></a>

### meeting.participants.pip.isSupported() ⇒ <code>boolean</code>
Checks whether Picture-in-Picture is available in this browser.

**Kind**: instance method of [<code>RTKPip</code>](#module_RTKPip)  
**Returns**: <code>boolean</code> - `true` when Picture-in-Picture is available.  
<a name="module_RTKPip+init"></a>

### meeting.participants.pip.init([options])
Initialize PiP and prepare sources.
The canvas is 1920x1080 unless both dimensions are passed.
The only other sizes accepted are 1280x720 and 3840x2160.

**Kind**: instance method of [<code>RTKPip</code>](#module_RTKPip)  

| Param | Type | Default | Description |
| --- | --- | --- | --- |
| [options] | <code>Object</code> |  |  |
| [options.height] | <code>number</code> |  |  |
| [options.width] | <code>number</code> |  |  |
| [options.maxParticipantsOnGrid] | <code>number</code> | <code>16</code> | Most participant videos shown at once, from 1 to 24. Pinned participants come first. When more are registered, one extra tile shows how many are left out, such as +19. |

<a name="module_RTKPip+disableSource"></a>

### meeting.participants.pip.disableSource(source)
**Kind**: instance method of [<code>RTKPip</code>](#module_RTKPip)  

| Param | Type |
| --- | --- |
| source | <code>string</code> | 

<a name="module_RTKPip+addSource"></a>

### meeting.participants.pip.addSource(id, element, enabled, [displayText])
Add a video source from the participant grid

**Kind**: instance method of [<code>RTKPip</code>](#module_RTKPip)  

| Param | Type | Description |
| --- | --- | --- |
| id | <code>string</code> | id for the source (ex. participant id) |
| element | <code>HTMLVideoElement</code> | HTMLVideoElement for the video source |
| enabled | <code>boolean</code> | if source is enabled |
| [displayText] | <code>string</code> | two character display text |

<a name="module_RTKPip+updateSource"></a>

### meeting.participants.pip.updateSource(id, source)
Update a video source

**Kind**: instance method of [<code>RTKPip</code>](#module_RTKPip)  

| Param | Type |
| --- | --- |
| id | <code>string</code> | 
| source | <code>any</code> | 

<a name="module_RTKPip+removeSource"></a>

### meeting.participants.pip.removeSource(id)
Remove the video source for the participant

**Kind**: instance method of [<code>RTKPip</code>](#module_RTKPip)  

| Param | Description |
| --- | --- |
| id | id for the source (ex. participant id) |

<a name="module_RTKPip+removePinnedSource"></a>

### meeting.participants.pip.removePinnedSource(id)
Remove the pinned source

**Kind**: instance method of [<code>RTKPip</code>](#module_RTKPip)  

| Param | Description |
| --- | --- |
| id | id for the source (ex. participant id) |

<a name="module_RTKPip+addScreenshareSource"></a>

### meeting.participants.pip.addScreenshareSource(id, element, enabled)
Add a screenshare source. Enabled screenshare sources are shown
in a row above the participant videos

**Kind**: instance method of [<code>RTKPip</code>](#module_RTKPip)  

| Param | Type | Description |
| --- | --- | --- |
| id | <code>string</code> | id for the source (ex. participant id) |
| element | <code>HTMLVideoElement</code> | HTMLVideoElement playing the screenshare |
| enabled | <code>boolean</code> | if source is enabled |

<a name="module_RTKPip+enableScreenshareSource"></a>

### meeting.participants.pip.enableScreenshareSource(source)
**Kind**: instance method of [<code>RTKPip</code>](#module_RTKPip)  

| Param | Type |
| --- | --- |
| source | <code>string</code> | 

<a name="module_RTKPip+disableScreenshareSource"></a>

### meeting.participants.pip.disableScreenshareSource(source)
**Kind**: instance method of [<code>RTKPip</code>](#module_RTKPip)  

| Param | Type |
| --- | --- |
| source | <code>string</code> | 

<a name="module_RTKPip+removeScreenshareSource"></a>

### meeting.participants.pip.removeScreenshareSource(id)
Remove the screenshare source for the participant

**Kind**: instance method of [<code>RTKPip</code>](#module_RTKPip)  

| Param | Type | Description |
| --- | --- | --- |
| id | <code>string</code> | id for the source (ex. participant id) |

<a name="module_RTKPip+addLivestreamPlaybackSource"></a>

### meeting.participants.pip.addLivestreamPlaybackSource(element)
Shows the livestream that a viewer is watching in Picture-in-Picture.
Pass the video element that plays the livestream in your application.
Calling this again replaces the earlier video element.
For cross-origin livestreams, set `crossOrigin` on the video element.

**Kind**: instance method of [<code>RTKPip</code>](#module_RTKPip)  

| Param | Type | Description |
| --- | --- | --- |
| element | <code>HTMLVideoElement</code> | HTMLVideoElement playing the livestream |

<a name="module_RTKPip+removeLivestreamPlaybackSource"></a>

### meeting.participants.pip.removeLivestreamPlaybackSource()
Removes the livestream from Picture-in-Picture.
Call this when the viewer stops watching the livestream,
or before the video element is removed from the page.

**Kind**: instance method of [<code>RTKPip</code>](#module_RTKPip)  
<a name="module_RTKPip+removeAllSources"></a>

### meeting.participants.pip.removeAllSources()
Remove all sources

**Kind**: instance method of [<code>RTKPip</code>](#module_RTKPip)  
<a name="module_RTKPip+enable"></a>

### meeting.participants.pip.enable()
Enable PiP

**Kind**: instance method of [<code>RTKPip</code>](#module_RTKPip)  
<a name="getInitials"></a>

Code from ui-kit. Same method used in the avatar component

**Kind**: global function  
