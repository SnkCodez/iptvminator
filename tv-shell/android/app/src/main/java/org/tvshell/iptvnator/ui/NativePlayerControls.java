package org.tvshell.iptvnator.ui;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.Dialog;
import android.view.KeyEvent;
import android.view.View;
import android.widget.Button;
import android.widget.Toast;

import androidx.annotation.OptIn;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.media3.common.C;
import androidx.media3.common.Format;
import androidx.media3.common.Player;
import androidx.media3.common.Tracks;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.ui.DefaultTrackNameProvider;
import androidx.media3.ui.PlayerView;
import androidx.media3.ui.TrackNameProvider;
import androidx.media3.ui.TrackSelectionDialogBuilder;

import java.util.IdentityHashMap;
import java.util.Map;

import org.tvshell.iptvnator.R;

/** Touch and remote actions share Media3's track selection and controller timing. */
@OptIn(markerClass = UnstableApi.class)
final class NativePlayerControls {
    /** Ids the web app understands, in the order of R.array.native_player_choices. */
    static final String[] PLAYER_CHOICES = { "html5", "artplayer", "videojs", "external" };

    /** Leaves Media3 for the player picked in the "Player" menu (TV layout only). */
    interface PlayerSwitch {
        void switchTo(String player);
    }

    private final Activity activity;
    private final NativePlayerView playerView;
    private final View bar;
    private final Button audio;
    private final Button subtitles;
    private final Button quality;
    private final Button picture;
    private final Button player;
    private Dialog dialog;
    private boolean failed;
    private Runnable controllerChange;

    NativePlayerControls(Activity activity, NativePlayerView playerView, PlayerSwitch playerSwitch) {
        this.activity = activity;
        this.playerView = playerView;
        bar = activity.findViewById(R.id.native_controls);
        audio = activity.findViewById(R.id.native_audio);
        subtitles = activity.findViewById(R.id.native_subtitles);
        quality = activity.findViewById(R.id.native_quality);
        picture = activity.findViewById(R.id.native_picture);
        player = activity.findViewById(R.id.native_player_switch);
        if (playerSwitch == null) {
            player.setVisibility(View.GONE);
        } else {
            player.setOnClickListener(button -> show(new AlertDialog.Builder(activity)
                .setTitle(R.string.native_playback_player)
                .setItems(R.array.native_player_choices, (choice, index) -> {
                    choice.dismiss();
                    playerSwitch.switchTo(PLAYER_CHOICES[index]);
                })
                .setNegativeButton(android.R.string.cancel, null).create(), player));
        }
        int padding = Math.round(8 * activity.getResources().getDisplayMetrics().density);
        ViewCompat.setOnApplyWindowInsetsListener(bar, (view, insets) -> {
            Insets cutout = insets.getInsets(WindowInsetsCompat.Type.displayCutout());
            view.setPadding(padding + cutout.left, padding + cutout.top, padding + cutout.right, padding);
            return insets;
        });
        activity.findViewById(R.id.native_back).setOnClickListener(button -> activity.finish());
        audio.setOnClickListener(button -> showTracks(C.TRACK_TYPE_AUDIO, R.string.native_playback_audio, audio));
        subtitles.setOnClickListener(button -> showTracks(C.TRACK_TYPE_TEXT, R.string.native_playback_subtitles, subtitles));
        quality.setOnClickListener(button -> showQuality());
        picture.setOnClickListener(button -> showPicture());
        playerView.setControllerVisibilityListener((PlayerView.ControllerVisibilityListener)
            visibility -> {
                bar.setVisibility(failed ? View.VISIBLE : visibility);
                if (controllerChange != null) controllerChange.run();
            });
        updateTracks(Tracks.EMPTY);
        updatePicture();
    }

    /** Runs each time Media3's controller shows or hides (the channel card moves with it). */
    void onControllerChange(Runnable listener) {
        controllerChange = listener;
    }

    void updateTracks(Tracks tracks) {
        if (failed) return;
        audio.setEnabled(supportedTracks(tracks, C.TRACK_TYPE_AUDIO) > 0);
        // Always reachable: without subtitles it says so (showTracks).
        subtitles.setEnabled(true);
        boolean captions = tracks.isTypeSelected(C.TRACK_TYPE_TEXT);
        subtitles.setSelected(captions);
        subtitles.setContentDescription(activity.getString(captions
            ? R.string.native_playback_subtitles_on : R.string.native_playback_subtitles_off));
        quality.setEnabled(supportedTracks(tracks, C.TRACK_TYPE_VIDEO) > 0);
    }

    private static int supportedTracks(Tracks tracks, int type) {
        int count = 0;
        for (Tracks.Group group : tracks.getGroups()) {
            if (group.getType() != type) continue;
            for (int index = 0; index < group.length; index++) {
                if (group.isTrackSupported(index)) count++;
            }
        }
        return count;
    }

    private void showTracks(int type, int title, View anchor) {
        Player player = playerView.getPlayer();
        if (player == null) return;
        if (type == C.TRACK_TYPE_TEXT && supportedTracks(player.getCurrentTracks(), C.TRACK_TYPE_TEXT) == 0) {
            // Said, not a greyed-out button: this video brings no subtitles.
            Toast.makeText(activity, R.string.native_subtitles_none, Toast.LENGTH_SHORT).show();
            return;
        }
        TrackSelectionDialogBuilder builder = new TrackSelectionDialogBuilder(activity, activity.getString(title), player, type)
            .setIsDisabled(player.getTrackSelectionParameters().disabledTrackTypes.contains(type))
            .setShowDisableOption(type == C.TRACK_TYPE_TEXT);
        if (type == C.TRACK_TYPE_TEXT) builder.setTrackNameProvider(subtitleNames(player.getCurrentTracks()));
        show(builder.build(), anchor);
    }

    /**
     * Subtitle tracks without a language or a label: "Subtitles 1 (language not set)", numbered in
     * the order the video lists them, instead of Media3's "Unknown". Others keep Media3's names.
     */
    private TrackNameProvider subtitleNames(Tracks tracks) {
        Map<Format, Integer> unnamed = new IdentityHashMap<>();
        for (Tracks.Group group : tracks.getGroups()) {
            if (group.getType() != C.TRACK_TYPE_TEXT) continue;
            for (int index = 0; index < group.length; index++) {
                Format format = group.getTrackFormat(index);
                if (SubtitlePrefs.base(format.language).isEmpty() && (format.label == null || format.label.isEmpty())) {
                    unnamed.put(format, unnamed.size() + 1);
                }
            }
        }
        TrackNameProvider media3 = new DefaultTrackNameProvider(activity.getResources());
        return format -> {
            Integer number = unnamed.get(format);
            return number != null ? activity.getString(R.string.native_subtitles_unnamed, number)
                : media3.getTrackName(format);
        };
    }

    private void showQuality() {
        Player player = playerView.getPlayer();
        if (player == null) return;
        if (supportedTracks(player.getCurrentTracks(), C.TRACK_TYPE_VIDEO) > 1) {
            showTracks(C.TRACK_TYPE_VIDEO, R.string.native_playback_quality, quality);
            return;
        }
        show(new AlertDialog.Builder(activity).setTitle(R.string.native_playback_quality)
            .setSingleChoiceItems(new String[] { activity.getString(R.string.native_playback_original) }, 0,
                (dialog, index) -> dialog.dismiss())
            .setNegativeButton(android.R.string.cancel, null).create(), quality);
    }

    private void showPicture() {
        show(new AlertDialog.Builder(activity).setTitle(R.string.native_playback_picture)
            .setSingleChoiceItems(R.array.native_picture_modes, playerView.getPictureMode(), (dialog, mode) -> {
                playerView.setPictureMode(mode);
                updatePicture();
                dialog.dismiss();
            }).setNegativeButton(android.R.string.cancel, null).create(), picture);
    }

    private void updatePicture() {
        String mode = activity.getResources().getStringArray(R.array.native_picture_modes)[playerView.getPictureMode()];
        picture.setContentDescription(activity.getString(R.string.native_playback_picture_description, mode));
    }

    private void show(Dialog next, View anchor) {
        if (dialog != null) return;
        dialog = next;
        int timeout = playerView.getControllerShowTimeoutMs();
        playerView.setControllerShowTimeoutMs(0);
        playerView.showController();
        next.setOnDismissListener(closed -> {
            dialog = null;
            playerView.setControllerShowTimeoutMs(timeout);
            if (!activity.isFinishing()) {
                playerView.showController();
                anchor.requestFocus();
            }
        });
        next.show();
    }

    void dismiss() {
        if (dialog != null) dialog.dismiss();
    }

    /** A track, quality, picture or player menu is open. */
    boolean menuOpen() {
        return dialog != null;
    }

    boolean handleKeyEvent(KeyEvent event) {
        if (event.getAction() != KeyEvent.ACTION_DOWN || dialog != null) return false;
        if (event.getKeyCode() == KeyEvent.KEYCODE_DPAD_UP && !bar.hasFocus()) {
            playerView.showController();
            (audio.isEnabled() ? audio : activity.findViewById(R.id.native_back)).requestFocus();
            return true;
        }
        if (event.getKeyCode() == KeyEvent.KEYCODE_DPAD_DOWN && bar.hasFocus() && playerView.getUseController()) {
            playerView.showController();
            playerView.findViewById(androidx.media3.ui.R.id.exo_play_pause).requestFocus();
            return true;
        }
        return false;
    }

    void showError() {
        failed = true;
        dismiss();
        bar.setVisibility(View.VISIBLE);
        audio.setEnabled(false);
        subtitles.setEnabled(false);
        quality.setEnabled(false);
        picture.setEnabled(false);
        activity.findViewById(R.id.native_mute).setEnabled(false);
    }
}
