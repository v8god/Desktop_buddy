# Desktop Buddy — Cursor Runtime Reliability

## Console messages in the reported log

### Benign development messages

The following are informational or development-only:

- React DevTools suggestion;
- Live2D/Cubism startup and version logs;
- keyboard detector ready message;
- push-to-talk armed/Space-hold messages;
- Tauri `Couldn't find callback id ...` immediately after a WebView hot reload.

The callback-id warning means Rust completed an asynchronous command after the development WebView was reloaded and its JavaScript callback table had already been replaced. It does not indicate database corruption, provider failure, or Live2D failure. A packaged production app does not normally hot-reload in this manner.

### Real error

`GlobalCursorTracker.ts:103 Uncaught (in promise) runtime error: failed to get cursor position` was a real error. `cursorPosition()` could reject, while the polling method had only `try/finally`; the rejection therefore escaped as an unhandled promise.

## Corrected behavior

The tracker now:

- catches every cursor and geometry rejection;
- continues polling after a bounded exponential backoff;
- throttles repeated console warnings;
- periodically refreshes window geometry;
- ignores stale asynchronous results after a reload/dispose;
- stops applying results when cursor tracking is disabled;
- cleans up on React disposal, `pagehide`, and `beforeunload`;
- reports recovery after a successful sample.

Expected transient warning:

```text
Desktop Buddy cursor position temporarily unavailable; retrying automatically in ... ms.
```

Expected recovery message:

```text
Desktop Buddy cursor tracking recovered.
```

There should be no `Uncaught (in promise)` cursor-position error.

## Remaining Tauri reload boundary

An already-running native request cannot be cancelled after it has crossed into Rust. Therefore one callback-id warning can still appear exactly when `npm run tauri dev` hot-reloads the WebView. It is safe to ignore when it occurs only during reload and the app resumes normally.
