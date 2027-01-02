package org.tvshell.iptvnator.ui;

import android.app.Activity;
import android.graphics.drawable.ClipDrawable;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.LayerDrawable;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.ProgressBar;
import android.widget.TextView;

import org.tvshell.iptvnator.R;

/**
 * Paints Media3's channel card (activity_native_player.xml) from a {@link ChannelCard}: the
 * theme's colours, or the dark card without them; the logo through {@link ChannelLogoLoader},
 * with the initials until it arrives (and when there is none).
 */
final class ChannelCardView {
    private static final int MARGIN_DP = 20;
    private static final int LOGO_DP = 64 - 2 * 6;

    private final View card;
    private final View badge;
    private final TextView initials;
    private final ImageView logo;
    private final TextView number;
    private final TextView name;
    private final TextView programme;
    private final ProgressBar progress;
    private final float density;
    private final ChannelLogoLoader logos;

    ChannelCardView(Activity activity) {
        card = activity.findViewById(R.id.native_channel_strip);
        badge = activity.findViewById(R.id.native_channel_badge);
        initials = activity.findViewById(R.id.native_channel_initials);
        logo = activity.findViewById(R.id.native_channel_logo);
        number = activity.findViewById(R.id.native_channel_number);
        name = activity.findViewById(R.id.native_channel_name);
        programme = activity.findViewById(R.id.native_channel_programme);
        progress = activity.findViewById(R.id.native_channel_progress);
        density = activity.getResources().getDisplayMetrics().density;
        logos = new ChannelLogoLoader(Math.round(LOGO_DP * density));
        badge.setClipToOutline(true);
    }

    View view() {
        return card;
    }

    /**
     * The card for {@code channel} at {@code now} (ms since 1970); {@code minutesLeft} formats
     * "N min left" in the app's language.
     */
    void paint(ChannelCard channel, long now, String minutesLeft) {
        int[] c = channel.palette();
        boolean themed = channel.colours != null;
        GradientDrawable background = new GradientDrawable();
        // The theme's surface lets a little of the picture through; the dark card stays as before.
        background.setColor(alpha(c[ChannelCard.SURFACE], themed ? 0xEB : 0xC7));
        background.setCornerRadius(16 * density);
        background.setStroke(Math.max(1, Math.round(density)), alpha(c[ChannelCard.TEXT], 0x33));
        card.setBackground(background);

        GradientDrawable circle = new GradientDrawable();
        circle.setShape(GradientDrawable.OVAL);
        circle.setColor(c[ChannelCard.ACCENT]);
        badge.setBackground(circle);
        initials.setText(channel.initials);
        initials.setTextColor(c[ChannelCard.ON_ACCENT]);

        number.setText(channel.numberText());
        number.setTextColor(c[ChannelCard.ACCENT_TEXT]);
        number.setVisibility(channel.numberText().isEmpty() ? View.GONE : View.VISIBLE);
        name.setText(channel.nameText());
        name.setTextColor(c[ChannelCard.TEXT]);

        boolean onAir = channel.onAir(now);
        String line = channel.programme;
        if (!line.isEmpty() && onAir) line = line + " · " + minutesLeft;
        programme.setText(line);
        programme.setTextColor(c[ChannelCard.TEXT_SECONDARY]);
        programme.setVisibility(line.isEmpty() ? View.GONE : View.VISIBLE);

        boolean bar = onAir && !channel.programme.isEmpty();
        progress.setVisibility(bar ? View.VISIBLE : View.GONE);
        if (bar) {
            progress.setProgressDrawable(bar(c[ChannelCard.PROGRESS], c[ChannelCard.PROGRESS_RAIL]));
            progress.setProgress(channel.progress(now, progress.getMax()));
        }
        card.setContentDescription(line.isEmpty() ? channel.title : channel.title + ". " + line);

        // The initials until the logo arrives; a failed or missing logo keeps them.
        logo.setImageDrawable(null);
        logo.setVisibility(View.GONE);
        initials.setVisibility(View.VISIBLE);
        logos.load(channel.title, channel.logo, image -> {
            if (image == null) return;
            logo.setImageBitmap(image);
            logo.setVisibility(View.VISIBLE);
            initials.setVisibility(View.INVISIBLE);
        });
    }

    /** Above Media3's own bottom controls while they show ({@code raisePx}), else 20 dp up. */
    void place(int raisePx) {
        ViewGroup.LayoutParams params = card.getLayoutParams();
        if (!(params instanceof FrameLayout.LayoutParams)) return;
        FrameLayout.LayoutParams frame = (FrameLayout.LayoutParams) params;
        int bottom = Math.round(MARGIN_DP * density) + Math.max(0, raisePx);
        if (frame.bottomMargin == bottom) return;
        frame.bottomMargin = bottom;
        card.setLayoutParams(frame);
    }

    /** Leaving Media3 (finish or onDestroy; twice is harmless): the logo threads stop. */
    void close() {
        logos.close();
    }

    private Drawable bar(int fill, int rail) {
        float radius = 3 * density;
        GradientDrawable back = new GradientDrawable();
        back.setColor(rail);
        back.setCornerRadius(radius);
        GradientDrawable front = new GradientDrawable();
        front.setColor(fill);
        front.setCornerRadius(radius);
        LayerDrawable layers = new LayerDrawable(new Drawable[] {
            back, new ClipDrawable(front, Gravity.START, ClipDrawable.HORIZONTAL),
        });
        layers.setId(0, android.R.id.background);
        layers.setId(1, android.R.id.progress);
        return layers;
    }

    private static int alpha(int colour, int alpha) {
        return (colour & 0x00FFFFFF) | (alpha << 24);
    }
}
