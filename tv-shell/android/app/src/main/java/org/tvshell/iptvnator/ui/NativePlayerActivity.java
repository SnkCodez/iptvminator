package org.tvshell.iptvnator.ui;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.view.KeyEvent;
import android.view.View;
import android.view.WindowManager;
import android.widget.ImageButton;
import android.widget.TextView;
import android.widget.Toast;

import androidx.annotation.OptIn;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import androidx.media3.common.AudioAttributes;
import androidx.media3.common.C;
import androidx.media3.common.ForwardingPlayer;
import androidx.media3.common.ForwardingSimpleBasePlayer;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MimeTypes;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.ui.CaptionStyleCompat;
import androidx.media3.ui.PlayerView;
import androidx.media3.ui.SubtitleView;
import androidx.media3.common.TrackSelectionOverride;
import androidx.media3.common.TrackSelectionParameters;
import androidx.media3.common.Tracks;
import androidx.media3.common.util.Log;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.datasource.HttpDataSource;
import androidx.media3.datasource.okhttp.OkHttpDataSource;
import androidx.media3.exoplayer.DefaultRenderersFactory;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.analytics.PlaybackStats;
import androidx.media3.exoplayer.analytics.PlaybackStatsListener;
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory;
import androidx.media3.exoplayer.source.UnrecognizedInputFormatException;
import androidx.media3.session.MediaSession;
import androidx.media3.session.SessionCommands;

import com.google.common.util.concurrent.Futures;
import com.google.common.util.concurrent.ListenableFuture;

import org.tvshell.iptvnator.R;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import okhttp3.HttpUrl;
import okhttp3.OkHttpClient;

@OptIn(markerClass = UnstableApi.class)
public final class NativePlayerActivity extends Activity {
    private static String checkpointId;
    private static Intent pausedCheckpoint;
    private ExoPlayer player;
    private MediaSession mediaSession;
    private NativePlayerView view;
    private NativePlayerControls controls;
    private ImageButton muteButton;
    private float nativeVolume;
    private float audibleVolume;
    private PlaybackStatsListener stats;
    private HttpUrl stream;
    private OkHttpClient httpClient;
    private boolean live;
    private boolean hls;
    private boolean autoplay = true;
    private boolean failed;
    private boolean ended;
    private boolean started;
    /** When the current buffering began (uptime ms), or -1: a long one is logged (LiveErrorLog). */
    private long bufferingSince = -1;
    private boolean positionVerified;
    private boolean canSnapshotCurrentPlayer;
    private boolean preserveSavedPosition;
    private long position;
    private long duration;
    private long played;
    private long initialSeek;
    private boolean seedCaptions;
    private TrackSelectionParameters trackPreferences;
    private String requestId;
    /** The app's language (the page's), for Media3's own notices; null: the TV's. */
    private String uiLanguage;
    /** The player picked in the "Player" menu; the web app plays the stream there. */
    private String switchTo;
    /** The app shows its TV layout: "Player" menu and double Back to leave. */
    private boolean tvLayout;
    private final DoubleBack doubleBack = new DoubleBack();
    private final TimelineScrub timelineScrub = new TimelineScrub();
    private final ChannelZapper<Intent> channelZapper = new ChannelZapper<>();
    /** A live channel that stops by itself opens again quietly (LiveReconnect). */
    private final LiveReconnect reconnect = new LiveReconnect();
    private final Runnable reconnectNow = () -> {
        if (isFinishing() || player == null || !live || failed) return;
        prepareStream();
        player.setPlayWhenReady(true);
    };
    private final ControlsAutoHide autoHide = new ControlsAutoHide();
    private final ChannelStrip channelStrip = new ChannelStrip();
    /** The live channel's card (banner L2): the latest the page sent, and its view. */
    private ChannelCard channelCard;
    private ChannelCardView channelCardView;
    private SubtitlePrefs subtitlePrefs;
    /** The key whose key-up belongs to a key that only showed the controls. */
    private int swallowKeyUp = -1;
    /** Media3's controller timeout, kept while a timeline point holds the controls up. */
    private int savedControllerTimeout = -1;
    private final Handler checkpointHandler = new Handler(Looper.getMainLooper());
    private final Runnable cacheCheckpoint = new Runnable() {
        @Override
        public void run() {
            if (player == null || isFinishing() || !ownsCheckpoint()) return;
            pausedCheckpoint = playbackResult();
            checkpointHandler.postDelayed(this, 1000);
        }
    };

    @Override
    protected void onCreate(Bundle savedState) {
        super.onCreate(savedState);
        uiLanguage = getIntent().getStringExtra("uiLanguage");
        requestId = getIntent().getStringExtra("requestId");
        if (requestId == null || !requestId.equals(checkpointId)) pausedCheckpoint = null;
        checkpointId = requestId;
        String url = getIntent().getStringExtra("url");
        stream = url == null ? null : HttpUrl.parse(url);
        if (stream == null) {
            finish();
            return;
        }
        setContentView(R.layout.activity_native_player);
        view = findViewById(R.id.native_player);
        if (savedState != null) view.setPictureMode(savedState.getInt("pictureMode"));
        // The TV layout's web app takes the stream back in the player picked in "Player".
        tvLayout = getIntent().getBooleanExtra("tvLayout", false);
        if (tvLayout) {
            channelCardView = new ChannelCardView(this);
            NativeChannelBus.listenForReplacements(this::replaceLiveStream);
            NativeChannelBus.listenForInfo(this::channelInfo);
        }
        controls = new NativePlayerControls(this, view, tvLayout ? this::switchToPlayer : null);
        // The card sits above Media3's own bottom controls while they show.
        if (tvLayout) controls.onControllerChange(() -> view.post(this::placeChannelCard));
        // As the web player's controls with a remote: they hide 4 s after the last key, by
        // ControlsAutoHide only. Media3's own timeout is off: it kept them up indefinitely when a
        // key reached it while paused (play/pause), and never armed again on the TV box.
        if (tvLayout) view.setControllerShowTimeoutMs(0);
        // Subtitles on a TV at a readable size until the subtitle settings arrive: ignore the
        // font sizes some files carry (they made them huge) and use Media3's standard size.
        // The web player's subtitle look (size, colour, background, position): SubtitlePrefs.
        // The sizes and colours some files carry are ignored (they made subtitles huge).
        subtitlePrefs = SubtitlePrefs.from(getIntent().getIntExtra("subtitleSize", 100),
            getIntent().getStringExtra("subtitleColor"), getIntent().getStringExtra("subtitleBackground"),
            getIntent().getStringExtra("subtitlePosition"), getIntent().getStringExtra("subtitleLanguage"));
        SubtitleView subtitleView = view.getSubtitleView();
        if (tvLayout && subtitleView != null) {
            subtitleView.setApplyEmbeddedFontSizes(false);
            subtitleView.setApplyEmbeddedStyles(false);
            subtitleView.setStyle(new CaptionStyleCompat(subtitlePrefs.foreground, subtitlePrefs.background,
                SubtitlePrefs.TRANSPARENT, subtitlePrefs.outline ? CaptionStyleCompat.EDGE_TYPE_OUTLINE
                    : CaptionStyleCompat.EDGE_TYPE_NONE, SubtitlePrefs.BLACK, null));
            subtitleView.setFractionalTextSize(subtitlePrefs.textFraction());
            subtitleView.setBottomPaddingFraction(subtitlePrefs.bottomFraction);
        }
        muteButton = findViewById(R.id.native_mute);
        nativeVolume = getIntent().getFloatExtra("volume", 1f);
        audibleVolume = nativeVolume > 0f ? nativeVolume : getIntent().getFloatExtra("audibleVolume", 0.5f);
        if (audibleVolume == 0f) audibleVolume = 0.5f;
        live = getIntent().getBooleanExtra("live", false);
        // A live channel on the TV: starting, changing channel or a stall must not bring the
        // controls up by themselves, or the next Up/Down would move between them instead of
        // changing the channel. OK, Left/Right, Back and the media keys still show them.
        if (tvLayout && live) view.setControllerAutoShow(false);
        showCardOnOpen(savedState != null);
        hls = getIntent().getBooleanExtra("hls", false);
        seedCaptions = getIntent().getBooleanExtra("captions", false);
        position = live ? 0 : getIntent().getLongExtra("position", 0);
        if (savedState != null) {
            nativeVolume = savedState.getFloat("volume", nativeVolume);
            position = savedState.getLong("position");
            duration = savedState.getLong("duration");
            positionVerified = savedState.getBoolean("positionVerified");
            started = savedState.getBoolean("started");
            played = savedState.getLong("played");
            failed = savedState.getBoolean("failed");
            hls = savedState.getBoolean("hls", hls);
            autoplay = savedState.getBoolean("playWhenReady");
            seedCaptions = savedState.getBoolean("seedCaptions", seedCaptions);
            Bundle tracks = savedState.getBundle("trackPreferences");
            if (tracks != null) trackPreferences = TrackSelectionParameters.fromBundle(tracks);
        }
        muteButton.setOnClickListener(button -> {
            if (player == null) return;
            nativeVolume = nativeVolume == 0f ? audibleVolume : 0f;
            player.setVolume(nativeVolume);
            updateMuteButton();
            view.showController();
        });
        updateMuteButton();
        view.setShowRewindButton(!live);
        view.setShowFastForwardButton(!live);
        view.requestFocus();
    }

    @Override
    protected void onStart() {
        super.onStart();
        if (stream == null || isFinishing()) return;
        if (failed) {
            showError();
            return;
        }
        // Media3's default exception logging can include signed media URLs.
        Log.setLogLevel(Log.LOG_LEVEL_OFF);
        if (httpClient == null) {
            httpClient = (OkHttpClient) getLastNonConfigurationInstance();
            if (httpClient == null) {
                httpClient = NativePlaybackRequest.client(stream, getIntent().getBundleExtra("headers"));
            }
        }
        OkHttpDataSource.Factory dataSource = new OkHttpDataSource.Factory(httpClient);
        DefaultRenderersFactory renderers = new DefaultRenderersFactory(this)
            .setExtensionRendererMode(DefaultRenderersFactory.EXTENSION_RENDERER_MODE_ON);
        player = new ExoPlayer.Builder(this, renderers)
            .setMediaSourceFactory(new DefaultMediaSourceFactory(dataSource))
            .setSeekBackIncrementMs(15_000)
            .setSeekForwardIncrementMs(30_000)
            .setAudioAttributes(AudioAttributes.DEFAULT, true)
            .setHandleAudioBecomingNoisy(true)
            .setUsePlatformDiagnostics(false)
            .build();
        player.setVolume(nativeVolume);
        if (trackPreferences == null) {
            // The app seeds captions. Android's caption language must not turn them on by itself.
            trackPreferences = player.getTrackSelectionParameters().buildUpon()
                .setPreferredTextLanguages()
                .setIgnoredTextSelectionFlags(~C.SELECTION_FLAG_FORCED).build();
        }
        player.setTrackSelectionParameters(trackPreferences);
        stats = new PlaybackStatsListener(false, null);
        player.addAnalyticsListener(stats);
        player.addListener(new Player.Listener() {
            @Override
            public void onIsPlayingChanged(boolean isPlaying) {
                started |= isPlaying;
                if (isPlaying) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                if (!live) return;
                if (!isPlaying) reconnect.paused();
                else if (reconnect.playing(SystemClock.uptimeMillis())) {
                    liveLog(LiveErrorLog.reconnected(reconnect.attempts()));
                    showReconnecting(false);
                }
            }

            @Override
            public void onTracksChanged(Tracks tracks) {
                controls.updateTracks(tracks);
                if (hasUnsupportedTrack(tracks, C.TRACK_TYPE_VIDEO)
                    || hasUnsupportedTrack(tracks, C.TRACK_TYPE_AUDIO)) {
                    failed = true;
                    player.stop();
                    showError();
                    return;
                }
                selectInitialCaption(tracks);
            }

            @Override
            public void onPlaybackStateChanged(int state) {
                if (live) noteStall(state);
                if (failed) return;
                if (state == Player.STATE_READY) {
                    applyInitialSeek();
                    canSnapshotCurrentPlayer = !preserveSavedPosition;
                    positionVerified |= canSnapshotCurrentPlayer;
                }
                if (state == Player.STATE_ENDED && player.getPlaybackState() == Player.STATE_ENDED
                    && !isFinishing()) {
                    ended = true;
                    finish();
                }
            }

            @Override
            public void onPlayerError(PlaybackException error) {
                if (!hls && !isFinishing() && error.getCause() instanceof UnrecognizedInputFormatException) {
                    // A manifest may be served behind an extensionless URL or a redirect.
                    hls = true;
                    prepareStream();
                    return;
                }
                if (live && reconnectAfter(error)) return;
                failed = true;
                showError();
            }
        });
        view.setPlayer(live ? new ForwardingPlayer(player) {
            @Override
            public Player.Commands getAvailableCommands() {
                return super.getAvailableCommands().buildUpon().removeAll(
                    Player.COMMAND_SEEK_TO_DEFAULT_POSITION, Player.COMMAND_SEEK_IN_CURRENT_MEDIA_ITEM,
                    Player.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM, Player.COMMAND_SEEK_TO_PREVIOUS,
                    Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM, Player.COMMAND_SEEK_TO_NEXT,
                    Player.COMMAND_SEEK_TO_MEDIA_ITEM, Player.COMMAND_SEEK_BACK, Player.COMMAND_SEEK_FORWARD
                ).build();
            }

            @Override
            public boolean isCommandAvailable(int command) {
                return getAvailableCommands().contains(command);
            }
        } : player);
        prepareStream();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (player != null && !failed && !isFinishing()) {
            openMediaSession();
            player.setPlayWhenReady(autoplay);
        }
        checkpointHandler.post(cacheCheckpoint);
        if (tvLayout) checkpointHandler.post(autoHideTick);
    }

    private void openMediaSession() {
        Player sessionPlayer = new ForwardingSimpleBasePlayer(player) {
            @Override
            protected State getState() {
                State state = super.getState();
                // Media3 errors can carry provider URLs, which the system session does not need.
                return state.buildUpon().setPlayerError(null).build();
            }

            @Override
            protected ListenableFuture<?> handleStop() {
                finish();
                return Futures.immediateVoidFuture();
            }
        };
        mediaSession = new MediaSession.Builder(this, sessionPlayer)
            .setId(UUID.randomUUID().toString())
            .setCallback(new MediaSession.Callback() {
                @Override
                public ListenableFuture<MediaSession.ConnectionResult> onConnectAsync(
                    MediaSession session, MediaSession.ControllerInfo controller) {
                    if (!controller.isTrusted()) {
                        return Futures.immediateFuture(MediaSession.ConnectionResult.reject());
                    }
                    // Keep provider URLs and media-item replacement out of Android's transport controls.
                    Player.Commands.Builder commands = new Player.Commands.Builder()
                        .addAll(Player.COMMAND_PLAY_PAUSE, Player.COMMAND_STOP);
                    if (!live) commands.addAll(Player.COMMAND_SEEK_BACK, Player.COMMAND_SEEK_FORWARD);
                    return Futures.immediateFuture(MediaSession.ConnectionResult.accept(SessionCommands.EMPTY, commands.build()));
                }

                @Override
                public boolean onMediaButtonEvent(MediaSession session, MediaSession.ControllerInfo controller, Intent intent) {
                    KeyEvent event = intent.getParcelableExtra(Intent.EXTRA_KEY_EVENT);
                    return controller.isTrusted() && event != null
                        && event.getKeyCode() == KeyEvent.KEYCODE_MEDIA_STOP && handleExitKey(event);
                }
            }).build();
    }

    @Override
    public Object onRetainNonConfigurationInstance() {
        return httpClient;
    }

    private void prepareStream() {
        canSnapshotCurrentPlayer = false;
        preserveSavedPosition = false;
        MediaItem.Builder media = new MediaItem.Builder().setUri(stream.toString());
        if (hls) media.setMimeType(MimeTypes.APPLICATION_M3U8);
        initialSeek = live ? 0 : position;
        player.setMediaItem(media.build());
        player.prepare();
    }

    private void applyInitialSeek() {
        long seek = initialSeek;
        initialSeek = 0;
        if (seek <= 0) return;
        // An out-of-range seek during preparation can leave a progressive stream at EOF.
        long length = player.getDuration();
        if (length != C.TIME_UNSET && seek >= length) return;
        preserveSavedPosition = !player.isCurrentMediaItemSeekable();
        if (!preserveSavedPosition) player.seekTo(seek);
    }

    /**
     * Subtitles on by default: the preferred language, else English, else the only track without a
     * language, else the first (SubtitlePrefs.choose). Forced tracks are not candidates.
     */
    private void selectInitialCaption(Tracks tracks) {
        if (!seedCaptions) return;
        List<Tracks.Group> groups = new ArrayList<>();
        List<Integer> indexes = new ArrayList<>();
        List<String> languages = new ArrayList<>();
        for (Tracks.Group group : tracks.getGroups()) {
            if (group.getType() != C.TRACK_TYPE_TEXT) continue;
            for (int index = 0; index < group.length; index++) {
                if (!group.isTrackSupported(index)
                    || (group.getTrackFormat(index).selectionFlags & C.SELECTION_FLAG_FORCED) != 0) continue;
                groups.add(group);
                indexes.add(index);
                languages.add(group.getTrackFormat(index).language);
            }
        }
        int chosen = SubtitlePrefs.choose(languages, subtitlePrefs == null ? "" : subtitlePrefs.language);
        if (chosen < 0) return;
        seedCaptions = false;
        player.setTrackSelectionParameters(player.getTrackSelectionParameters().buildUpon()
            .setOverrideForType(new TrackSelectionOverride(groups.get(chosen).getMediaTrackGroup(),
                indexes.get(chosen))).build());
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
            controller.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            controller.hide(WindowInsetsCompat.Type.systemBars());
        }
    }

    private static boolean hasUnsupportedTrack(Tracks tracks, int type) {
        return tracks.containsType(type) && !tracks.isTypeSupported(type, true);
    }

    private void updateMuteButton() {
        boolean muted = nativeVolume == 0f;
        muteButton.setImageResource(muted
            ? android.R.drawable.ic_lock_silent_mode : android.R.drawable.ic_lock_silent_mode_off);
        muteButton.setContentDescription(getString(muted
            ? R.string.native_playback_unmute : R.string.native_playback_mute));
    }

    private void showError() {
        view.setCustomErrorMessage(getString(R.string.native_playback_failed));
        view.setUseController(false);
        controls.showError();
        releaseMediaSession();
    }

    private void releaseMediaSession() {
        if (mediaSession == null) return;
        mediaSession.release();
        mediaSession = null;
    }

    @Override
    protected void onUserLeaveHint() {
        super.onUserLeaveHint();
        // Home can be followed by a launcher relaunch before onStop delivers the result.
        if (!isFinishing()) finish();
    }

    @Override
    protected void onPause() {
        checkpointHandler.removeCallbacks(cacheCheckpoint);
        checkpointHandler.removeCallbacks(autoHideTick);
        releaseMediaSession();
        if (player != null) {
            autoplay = player.getPlayWhenReady();
            player.pause();
            if (!isFinishing() && ownsCheckpoint()) pausedCheckpoint = playbackResult();
        }
        super.onPause();
    }

    @Override
    protected void onStop() {
        if (controls != null) controls.dismiss();
        checkpointHandler.removeCallbacks(reconnectNow);
        if (player != null) {
            snapshot();
            played = playedMs();
            trackPreferences = player.getTrackSelectionParameters();
            view.setPlayer(null);
            player.release();
            player = null;
        }
        super.onStop();
        // Other ways of leaving the player may stop it without a user leave hint.
        if (!isFinishing() && !isChangingConfigurations()) finish();
    }

    @Override
    protected void onDestroy() {
        // Recreated (a configuration change) without finish(): the logo threads stop too.
        if (channelCardView != null) channelCardView.close();
        super.onDestroy();
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        snapshot();
        if (view != null) outState.putInt("pictureMode", view.getPictureMode());
        outState.putFloat("volume", nativeVolume);
        outState.putLong("position", position);
        outState.putLong("duration", duration);
        outState.putBoolean("positionVerified", positionVerified);
        outState.putBoolean("started", started);
        outState.putLong("played", playedMs());
        outState.putBoolean("failed", failed);
        outState.putBoolean("hls", hls);
        outState.putBoolean("playWhenReady", autoplay);
        outState.putBoolean("seedCaptions", seedCaptions);
        TrackSelectionParameters tracks = player == null ? trackPreferences : player.getTrackSelectionParameters();
        if (tracks != null) outState.putBundle("trackPreferences", tracks.toBundle());
        super.onSaveInstanceState(outState);
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        if (tvLayout && event.getAction() == KeyEvent.ACTION_DOWN) autoHide.keyPressed(SystemClock.uptimeMillis());
        if (tvLayout && handleChannelKey(event)) return true;
        if (tvLayout && revealOnly(event)) return true;
        if (tvLayout && handleTimelineKey(event)) return true;
        if (view != null && findViewById(R.id.native_controls).hasFocus()) view.showController();
        if (controls != null && controls.handleKeyEvent(event)) return true;
        return handleExitKey(event) || super.dispatchKeyEvent(event);
    }

    /**
     * TV layout, controls hidden (ControlsAutoHide): the first arrow or OK only shows them, without
     * pressing the focused button; its key-up is swallowed too.
     */
    private boolean revealOnly(KeyEvent event) {
        int code = event.getKeyCode();
        if (event.getAction() == KeyEvent.ACTION_UP && code == swallowKeyUp) {
            swallowKeyUp = -1;
            return true;
        }
        boolean navigation = code == KeyEvent.KEYCODE_DPAD_UP || code == KeyEvent.KEYCODE_DPAD_DOWN
            || code == KeyEvent.KEYCODE_DPAD_LEFT || code == KeyEvent.KEYCODE_DPAD_RIGHT
            || code == KeyEvent.KEYCODE_DPAD_CENTER || code == KeyEvent.KEYCODE_ENTER;
        if (view == null || event.getAction() != KeyEvent.ACTION_DOWN
            || !ControlsAutoHide.revealOnly(view.isControllerFullyVisible(), navigation, failed)) return false;
        swallowKeyUp = code;
        view.showController();
        if (live && channelStrip.reveal(SystemClock.uptimeMillis())) showChannelStrip();
        return true;
    }

    /**
     * The live page's channel card (its remote-control status). A new channel or programme shows
     * it; the same one again (a logo or colours that changed) repaints it only while it shows.
     */
    private void channelInfo(ChannelCard card) {
        if (!live || channelCardView == null) return;
        channelCard = card;
        long now = SystemClock.uptimeMillis();
        if (channelStrip.update(card.title, card.programme, now)) showChannelStrip();
        else if (channelStrip.visible(now)) paintChannelCard();
    }

    /**
     * A live channel opening (the first time, or back from the guide or the list) shows its card
     * as Up/Down does: the page's, sent before this player listened, or the name alone until it
     * arrives (ChannelCardOnOpen). Once per opening: the same card again does not bring it back.
     */
    private void showCardOnOpen(boolean rebuilt) {
        String title = getIntent().getStringExtra("title");
        if (channelCardView == null || !ChannelCardOnOpen.shows(live, tvLayout, rebuilt, title)) return;
        long now = SystemClock.uptimeMillis();
        channelCard = NativeChannelBus.cardForOpening(title, now);
        if (channelStrip.update(channelCard.title, channelCard.programme, now)) {
            // After the first layout: the card's place depends on the player's size.
            view.post(this::showChannelStrip);
        }
    }

    private final Runnable hideChannelStrip = () -> {
        if (channelCardView != null) channelCardView.view().setVisibility(View.GONE);
    };

    private void showChannelStrip() {
        if (channelCardView == null || view == null || channelCard == null) return;
        paintChannelCard();
        placeChannelCard();
        channelCardView.view().setVisibility(View.VISIBLE);
        view.removeCallbacks(hideChannelStrip);
        view.postDelayed(hideChannelStrip, ChannelStrip.SHOW_MS);
    }

    private void paintChannelCard() {
        long wall = System.currentTimeMillis();
        String left = String.format(java.util.Locale.ROOT, appText(R.string.native_channel_minutes_left),
            channelCard.minutesLeft(wall));
        channelCardView.paint(channelCard, wall, left);
    }

    /** Above Media3's bottom controls (time bar and buttons) while they show; else at the edge. */
    private void placeChannelCard() {
        if (channelCardView == null || view == null) return;
        int raise = 0;
        if (view.isControllerFullyVisible()) {
            int top = view.getHeight();
            for (int id : new int[] {androidx.media3.ui.R.id.exo_bottom_bar, androidx.media3.ui.R.id.exo_progress}) {
                View part = view.findViewById(id);
                if (part != null && part.getVisibility() == View.VISIBLE) top = Math.min(top, topIn(part, view));
            }
            raise = view.getHeight() - top;
        }
        channelCardView.place(raise);
    }

    /** {@code child}'s top inside {@code ancestor}, by layout (Media3's slide animation aside). */
    private static int topIn(View child, View ancestor) {
        int top = 0;
        for (View at = child; at != null && at != ancestor; ) {
            top += at.getTop();
            at = at.getParent() instanceof View ? (View) at.getParent() : null;
        }
        return top;
    }

    /** Twice a second: hide the controls 4 s after the last key (TV layout). */
    private final Runnable autoHideTick = new Runnable() {
        @Override
        public void run() {
            if (view == null || player == null || isFinishing()) return;
            int state = player.getPlaybackState();
            boolean busy = failed || !player.getPlayWhenReady() || state == Player.STATE_BUFFERING
                || state == Player.STATE_IDLE || state == Player.STATE_ENDED
                || (controls != null && controls.menuOpen()) || timelineScrub.isChoosing();
            if (autoHide.tick(SystemClock.uptimeMillis(), view.isControllerFullyVisible(), busy)) {
                view.hideController();
            }
            checkpointHandler.postDelayed(this, 500);
        }
    };

    /**
     * TV layout, a live channel, controls hidden: Up asks the web app for the next channel of the
     * category and Down for the previous one (one at a time: ChannelZapper; the web app's bridge,
     * tvShellChannelBridge, gives each key its meaning). With the controls up, Up/Down keep moving
     * between them.
     */
    private boolean handleChannelKey(KeyEvent event) {
        int code = event.getKeyCode();
        if (!live || player == null || view == null || failed
            || (code != KeyEvent.KEYCODE_DPAD_UP && code != KeyEvent.KEYCODE_DPAD_DOWN
                && code != KeyEvent.KEYCODE_CHANNEL_UP && code != KeyEvent.KEYCODE_CHANNEL_DOWN)) return false;
        boolean channelKey = code == KeyEvent.KEYCODE_CHANNEL_UP || code == KeyEvent.KEYCODE_CHANNEL_DOWN;
        boolean down = event.getAction() == KeyEvent.ACTION_DOWN;
        if (!channelKey && view.isControllerFullyVisible()) {
            if (down) channelLog("controls up: the key moves between them");
            return false;
        }
        if (!down) return true;
        if (event.getRepeatCount() > 0) return true;
        boolean up = code == KeyEvent.KEYCODE_DPAD_UP || code == KeyEvent.KEYCODE_CHANNEL_UP;
        int step = channelZapper.press(up ? 1 : -1, SystemClock.uptimeMillis());
        if (step == 0) channelLog((up ? "up" : "down") + " waits for the change on its way");
        else sendChannelStep(step);
        return true;
    }

    /**
     * One step (1 = Up, -1 = Down) to the web app. With no page to ask, the waiting presses are
     * dropped and a held channel opens; with no answer in time, the same (checkChannelTimeout).
     */
    private void sendChannelStep(int step) {
        String direction = step > 0 ? "up" : "down";
        if (NativeChannelBus.step(direction)) {
            channelLog(direction + " sent to the page");
            checkpointHandler.removeCallbacks(checkChannelTimeout);
            checkpointHandler.postDelayed(checkChannelTimeout, ChannelZapper.TIMEOUT_MS);
            return;
        }
        channelLog(direction + " dropped: no page to ask");
        openLiveStream(channelZapper.giveUp());
    }

    private final Runnable checkChannelTimeout = () -> {
        if (channelZapper.isPending(SystemClock.uptimeMillis())) {
            checkpointHandler.postDelayed(this.checkChannelTimeout, 250);
            return;
        }
        Intent held = channelZapper.expire(SystemClock.uptimeMillis());
        if (held != null) {
            channelLog("no answer in time: opening the last channel that arrived");
            openLiveStream(held);
        }
    };

    /** One of the app's strings in the app's language (AppLanguage), not necessarily the TV's. */
    private String appText(int id) {
        java.util.Locale system = getResources().getConfiguration().getLocales().get(0);
        java.util.Locale wanted = AppLanguage.locale(uiLanguage, system);
        if (wanted.equals(system)) return getString(id);
        android.content.res.Configuration config =
            new android.content.res.Configuration(getResources().getConfiguration());
        config.setLocale(wanted);
        return createConfigurationContext(config).getString(id);
    }

    /** A live channel's errors and long stalls in logcat (tag TvShell): LiveErrorLog's fixed words. */
    private static void liveLog(String message) {
        if (message != null) android.util.Log.d(org.tvshell.iptvnator.ShellApp.TAG, "[live] " + message);
    }

    /** Times each buffering; one of at least LiveErrorLog.STALL_MS is logged when it ends. */
    private void noteStall(int state) {
        long now = SystemClock.uptimeMillis();
        if (state == Player.STATE_BUFFERING) {
            if (bufferingSince < 0) bufferingSince = now;
            return;
        }
        if (bufferingSince >= 0) liveLog(LiveErrorLog.stalled(now - bufferingSince));
        bufferingSince = -1;
    }

    /**
     * A live channel's error: logged, then retried quietly when LiveReconnect allows it (true).
     * Media3 has already released the stream; stop() keeps it so until the attempt, so the
     * provider never sees two connections.
     */
    private boolean reconnectAfter(PlaybackException error) {
        noteStall(Player.STATE_IDLE);
        int status = httpStatus(error);
        liveLog(LiveErrorLog.error(error.getErrorCodeName(), error.errorCode, status, error.getCause()));
        long wait = reconnect.failed(kind(error), status, SystemClock.uptimeMillis());
        if (wait == LiveReconnect.GIVE_UP) {
            if (reconnect.attempts() > 0) liveLog(LiveErrorLog.gaveUp(reconnect.attempts()));
            showReconnecting(false);
            return false;
        }
        liveLog(LiveErrorLog.reconnect(reconnect.attempts(), LiveReconnect.WAITS_MS.length, wait));
        player.stop();
        // After Media3's own view has handled the error (it hides the ring while idle).
        checkpointHandler.post(() -> showReconnecting(reconnect.reconnecting()));
        checkpointHandler.removeCallbacks(reconnectNow);
        checkpointHandler.postDelayed(reconnectNow, wait);
        return true;
    }

    /** A new channel, or leaving: no attempt is left waiting. */
    private void cancelReconnect() {
        checkpointHandler.removeCallbacks(reconnectNow);
        reconnect.reset();
        showReconnecting(false);
    }

    private static LiveReconnect.Kind kind(PlaybackException error) {
        switch (error.errorCode) {
            case PlaybackException.ERROR_CODE_BEHIND_LIVE_WINDOW:
                return LiveReconnect.Kind.BEHIND_LIVE_WINDOW;
            case PlaybackException.ERROR_CODE_TIMEOUT:
            case PlaybackException.ERROR_CODE_IO_UNSPECIFIED:
            case PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED:
            case PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_TIMEOUT:
                return LiveReconnect.Kind.NETWORK;
            case PlaybackException.ERROR_CODE_IO_BAD_HTTP_STATUS:
                return LiveReconnect.Kind.HTTP;
            default:
                return LiveReconnect.Kind.OTHER;
        }
    }

    /**
     * The loading ring while a reconnect lasts: on its own Media3 shows none (show_buffering is
     * "never"), and none at all while the player waits idle between attempts.
     */
    private void showReconnecting(boolean on) {
        if (view == null) return;
        view.setShowBuffering(on ? PlayerView.SHOW_BUFFERING_ALWAYS : PlayerView.SHOW_BUFFERING_NEVER);
        View ring = view.findViewById(androidx.media3.ui.R.id.exo_buffering);
        if (on && ring != null) ring.setVisibility(View.VISIBLE);
    }

    /** The HTTP status behind a playback error (only its number), or -1. */
    private static int httpStatus(PlaybackException error) {
        for (Throwable cause = error.getCause(); cause != null; cause = cause.getCause()) {
            if (cause instanceof HttpDataSource.InvalidResponseCodeException) {
                return ((HttpDataSource.InvalidResponseCodeException) cause).responseCode;
            }
            if (cause.getCause() == cause) break;
        }
        return -1;
    }

    /** Channel up/down diagnostics in logcat (tag TvShell): no stream addresses or names. */
    private static void channelLog(String message) {
        android.util.Log.d(org.tvshell.iptvnator.ShellApp.TAG, "[channel] media3 " + message);
    }

    /**
     * The web app's next channel. The old stream stops at once (closing its connection). While
     * more presses wait, the channel is only held and the next step goes: only the channel the
     * presses end on opens, so the provider never sees the ones in between.
     */
    private void replaceLiveStream(Intent next) {
        channelLog("new stream from the page");
        // A reconnect of the old channel is dropped: the new one starts afresh.
        cancelReconnect();
        if (isFinishing() || player == null || !live) {
            channelZapper.reset();
            return;
        }
        player.stop();
        player.clearMediaItems();
        String language = next.getStringExtra("uiLanguage");
        if (language != null) uiLanguage = language;
        // The strip shows each channel at once; the page's status adds its number and programme
        // (usually just before: then the name alone keeps them, ChannelStrip.stream).
        String title = next.getStringExtra("title");
        if (title != null && channelStrip.stream(title, SystemClock.uptimeMillis())) {
            // Another channel: its name alone, never the channel before's number, logo or bar.
            channelCard = ChannelCard.named(title, channelCard);
            showChannelStrip();
        }
        int waiting = channelZapper.received(next, SystemClock.uptimeMillis());
        if (waiting != 0) {
            channelLog("more presses waiting: this channel is skipped");
            sendChannelStep(waiting);
            return;
        }
        checkpointHandler.removeCallbacks(checkChannelTimeout);
        // It opens 300 ms after the last press (ChannelZapper.GAP_MS); a press before drops it.
        checkpointHandler.removeCallbacks(openSettledChannel);
        checkpointHandler.postDelayed(openSettledChannel,
            Math.max(0, channelZapper.openIn(SystemClock.uptimeMillis())));
    }

    private final Runnable openSettledChannel = () -> {
        long wait = channelZapper.openIn(SystemClock.uptimeMillis());
        if (wait > 0) {
            checkpointHandler.postDelayed(this.openSettledChannel, wait);
            return;
        }
        openLiveStream(channelZapper.open(SystemClock.uptimeMillis()));
    };

    /** Opens a live channel the web app sent (the previous stream is already stopped). */
    private void openLiveStream(Intent next) {
        HttpUrl url = next == null ? null : HttpUrl.parse(String.valueOf(next.getStringExtra("url")));
        if (url == null || isFinishing() || player == null || !live) return;
        player.stop();
        player.clearMediaItems();
        stream = url;
        hls = next.getBooleanExtra("hls", false);
        ended = false;
        prepareStream();
        player.setPlayWhenReady(true);
    }

    /**
     * TV layout, a movie or an episode: Left/Right on the timeline work as on the web player's
     * (TimelineScrub). The keys it takes never reach Media3's time bar, which would seek at once.
     */
    private boolean handleTimelineKey(KeyEvent event) {
        if (player == null || live || view == null) return false;
        View focused = getCurrentFocus();
        boolean onTimeline = focused != null && focused.getId() == androidx.media3.ui.R.id.exo_progress;
        int code = event.getKeyCode();
        boolean arrow = code == KeyEvent.KEYCODE_DPAD_LEFT || code == KeyEvent.KEYCODE_DPAD_RIGHT;
        boolean ok = code == KeyEvent.KEYCODE_DPAD_CENTER || code == KeyEvent.KEYCODE_ENTER;
        boolean down = event.getAction() == KeyEvent.ACTION_DOWN;
        if (!timelineScrub.isChoosing()) {
            if (!onTimeline || !arrow) return false;
            // A held arrow is not a double tap.
            if (down && event.getRepeatCount() == 0) {
                TimelineScrub.Result result = timelineScrub.arrow(code == KeyEvent.KEYCODE_DPAD_LEFT ? -1 : 1,
                    SystemClock.uptimeMillis(), player.getCurrentPosition(), Math.max(0, player.getDuration()));
                showTimelineResult(result);
            }
            return true;
        }
        if (arrow) {
            if (down) showTimelineResult(timelineScrub.arrow(code == KeyEvent.KEYCODE_DPAD_LEFT ? -1 : 1,
                SystemClock.uptimeMillis(), player.getCurrentPosition(), Math.max(0, player.getDuration())));
            return true;
        }
        if (ok || code == KeyEvent.KEYCODE_BACK) {
            // Back here cancels the point; it is not the first Back of the double Back.
            if (!down && !event.isCanceled()) {
                TimelineScrub.Result result = ok ? timelineScrub.ok() : timelineScrub.back();
                if (result.kind == TimelineScrub.Kind.JUMP) player.seekTo(result.value);
                hideTimelineNote();
            }
            return true;
        }
        return false;
    }

    private void showTimelineResult(TimelineScrub.Result result) {
        TextView note = findViewById(R.id.native_timeline_note);
        view.removeCallbacks(hideTimelineNote);
        if (result.kind == TimelineScrub.Kind.EXPLAIN) {
            note.setText(result.value < 0 ? R.string.native_timeline_rewind : R.string.native_timeline_forward);
            view.postDelayed(hideTimelineNote, 1500);
        } else if (result.kind == TimelineScrub.Kind.CHOOSING) {
            long duration = player.getDuration();
            String total = duration > 0 ? " / " + TimelineScrub.clock(duration) : "";
            boolean ahead = result.value >= player.getCurrentPosition();
            note.setText((ahead ? "⏩ " : "⏪ ") + TimelineScrub.clock(result.value) + total + "\n"
                + getString(R.string.native_timeline_jump));
            // The controls stay up while a point is being chosen.
            if (savedControllerTimeout < 0) savedControllerTimeout = view.getControllerShowTimeoutMs();
            view.setControllerShowTimeoutMs(0);
        } else {
            return;
        }
        view.showController();
        note.setVisibility(View.VISIBLE);
    }

    private final Runnable hideTimelineNote = this::hideTimelineNote;

    private void hideTimelineNote() {
        TextView note = findViewById(R.id.native_timeline_note);
        if (note != null) note.setVisibility(View.GONE);
        if (view != null && savedControllerTimeout >= 0) {
            view.setControllerShowTimeoutMs(savedControllerTimeout);
            savedControllerTimeout = -1;
            view.showController();
        }
    }

    private boolean handleExitKey(KeyEvent event) {
        int code = event.getKeyCode();
        if (code == KeyEvent.KEYCODE_BACK || code == KeyEvent.KEYCODE_MEDIA_STOP) {
            if (event.getAction() != KeyEvent.ACTION_UP || event.isCanceled()) return true;
            // TV layout: Back twice to leave. The first shows the notice and, on a movie or an
            // episode, the controls; on a live channel it closes them, so Up/Down change the
            // channel again at once. Stop, and the error screen ("press Back to return"), leave
            // at once.
            if (tvLayout && code == KeyEvent.KEYCODE_BACK && !failed
                    && !doubleBack.press(SystemClock.uptimeMillis())) {
                if (view != null && DoubleBack.firstBackShowsControls(live)) view.showController();
                else if (view != null) view.hideController();
                Toast.makeText(this, appText(R.string.native_playback_exit_hint), Toast.LENGTH_SHORT).show();
                return true;
            }
            finish();
            return true;
        }
        return false;
    }

    private void switchToPlayer(String player) {
        switchTo = player;
        finish();
    }

    @Override
    public void finish() {
        // Leaving drops the presses still waiting and a reconnect: nothing opens a channel again.
        channelZapper.reset();
        checkpointHandler.removeCallbacks(checkChannelTimeout);
        checkpointHandler.removeCallbacks(openSettledChannel);
        checkpointHandler.removeCallbacks(reconnectNow);
        if (tvLayout) {
            NativeChannelBus.listenForReplacements(null);
            NativeChannelBus.listenForInfo(null);
        }
        if (channelCardView != null) channelCardView.close();
        Intent result = playbackResult();
        if (ownsCheckpoint() && !isFinishing()) {
            pausedCheckpoint = result;
            Bundle content = getIntent().getBundleExtra("checkpointContent");
            if (content != null) {
                new NativePlaybackCheckpoints(this).saveResult(content, requestId, result);
            }
        }
        setResult(RESULT_OK, result);
        // Android can route media buttons to this session until onStop runs.
        releaseMediaSession();
        super.finish();
    }

    static Intent takeCheckpoint(String id) {
        if (!id.equals(checkpointId)) return null;
        Intent result = pausedCheckpoint;
        checkpointId = null;
        pausedCheckpoint = null;
        return result;
    }

    static void revokeCheckpoint(String id) {
        takeCheckpoint(id);
    }

    private boolean ownsCheckpoint() {
        return requestId != null && requestId.equals(checkpointId);
    }

    private Intent playbackResult() {
        snapshot();
        boolean completed = ended && started && !live;
        // At natural EOF, the terminal playhead gives the runtime of a stream
        // that did not advertise its duration. Back and Home keep the resume guard.
        if (completed && player != null) {
            duration = Math.max(1000, Math.max(player.getDuration(), player.getCurrentPosition()));
            position = duration;
        }
        boolean savePosition = positionVerified || completed;
        return new Intent().putExtra("savedAt", System.currentTimeMillis())
            .putExtra("position", savePosition ? position : 0)
            .putExtra("duration", savePosition ? duration : 0)
            .putExtra("played", playedMs()).putExtra("started", started)
            .putExtra("ended", completed || (live && ended)).putExtra("failed", failed)
            .putExtra("switchTo", switchTo);
    }

    private long playedMs() {
        if (player == null) return played;
        PlaybackStats snapshot = stats.getCombinedPlaybackStats();
        return played + snapshot.getTotalPlayTimeMs();
    }

    private void snapshot() {
        if (player == null || live || !canSnapshotCurrentPlayer) return;
        duration = Math.max(0, player.getDuration());
        position = Math.max(0, player.getCurrentPosition());
        if (duration > 0) position = Math.min(duration, position);
    }
}
