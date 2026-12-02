import java.awt.Graphics2D;
import java.awt.RenderingHints;
import java.awt.image.BufferedImage;
import java.io.File;
import java.nio.file.Files;
import javax.imageio.ImageIO;

/**
 * Builds the Android launcher icons from the YAFRA logo without Gradle or any
 * image library: the legacy square mipmaps, the adaptive-icon foreground
 * layers, the adaptive-icon XML and the background colour taken from the logo.
 *
 * Usage (from yos-web/):
 *   java scripts/GenerateLauncherIcon.java public/yafra-logo.jpg android-shell/res
 */
public class GenerateLauncherIcon {

    private static final String[] DENSITIES = { "mdpi", "hdpi", "xhdpi", "xxhdpi", "xxxhdpi" };
    private static final int[] LEGACY_SIZE = { 48, 72, 96, 144, 192 };
    // Adaptive icons are drawn on a 108dp canvas, but the launcher only promises
    // that the inner 66dp survive the device mask, so the artwork fills that.
    private static final int[] ADAPTIVE_SIZE = { 108, 162, 216, 324, 432 };
    private static final double SAFE_ZONE = 66.0 / 108.0;
    // The logo is an opaque tile. If its corner is transparent there is no colour
    // to sample, so fall back to the navy the artwork itself sits on.
    private static final int FALLBACK_BACKGROUND = 0x11212E;

    public static void main(String[] args) throws Exception {
        File source = new File(args.length > 0 ? args[0] : "public/yafra-logo.jpg");
        File res = new File(args.length > 1 ? args[1] : "android-shell/res");
        if (!source.isFile()) {
            throw new IllegalArgumentException("Logo not found: " + source.getAbsolutePath());
        }
        BufferedImage logo = ImageIO.read(source);
        if (logo == null) {
            throw new IllegalArgumentException("Unsupported image: " + source);
        }
        if (logo.getWidth() != logo.getHeight()) {
            throw new IllegalArgumentException("Launcher artwork must be square, got "
                    + logo.getWidth() + "x" + logo.getHeight() + ": " + source);
        }

        for (int i = 0; i < DENSITIES.length; i++) {
            File dir = directory(new File(res, "mipmap-" + DENSITIES[i]));
            ImageIO.write(draw(logo, LEGACY_SIZE[i], 1.0), "png", new File(dir, "ic_launcher.png"));
            ImageIO.write(draw(logo, ADAPTIVE_SIZE[i], SAFE_ZONE), "png",
                    new File(dir, "ic_launcher_foreground.png"));
        }

        File anydpi = directory(new File(res, "mipmap-anydpi-v26"));
        String adaptive = "<?xml version=\"1.0\" encoding=\"utf-8\"?>\n"
                + "<adaptive-icon xmlns:android=\"http://schemas.android.com/apk/res/android\">\n"
                + "    <background android:drawable=\"@color/ic_launcher_background\" />\n"
                + "    <foreground android:drawable=\"@mipmap/ic_launcher_foreground\" />\n"
                + "</adaptive-icon>\n";
        writeText(new File(anydpi, "ic_launcher.xml"), adaptive);
        writeText(new File(anydpi, "ic_launcher_round.xml"), adaptive);

        String background = String.format("#%06X", backdropColor(logo));
        writeText(new File(directory(new File(res, "values")), "colors.xml"),
                "<?xml version=\"1.0\" encoding=\"utf-8\"?>\n"
                        + "<resources>\n"
                        + "    <color name=\"ic_launcher_background\">" + background + "</color>\n"
                        + "</resources>\n");

        System.out.println("Launcher icons written to " + res.getAbsolutePath()
                + " (background " + background + ")");
    }

    /**
     * Draws the artwork centred on a size x size transparent canvas, at the given
     * fraction of the canvas: 1.0 for a legacy icon, the safe zone for the
     * adaptive foreground, whose outer ring is then just the background colour.
     */
    private static BufferedImage draw(BufferedImage logo, int size, double scale) {
        BufferedImage out = new BufferedImage(size, size, BufferedImage.TYPE_INT_ARGB);
        Graphics2D g = out.createGraphics();
        g.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BICUBIC);
        g.setRenderingHint(RenderingHints.KEY_RENDERING, RenderingHints.VALUE_RENDER_QUALITY);
        g.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
        int art = (int) Math.round(size * scale);
        int offset = (size - art) / 2;
        g.drawImage(logo, offset, offset, art, art, null);
        g.dispose();
        return out;
    }

    /** The colour around the artwork: its opaque corner pixel, else the fallback. */
    private static int backdropColor(BufferedImage logo) {
        int pixel = logo.getRGB(0, 0);
        return (pixel >>> 24) == 0xFF ? pixel & 0xFFFFFF : FALLBACK_BACKGROUND;
    }

    private static File directory(File dir) {
        if (!dir.isDirectory() && !dir.mkdirs()) {
            throw new IllegalStateException("Cannot create " + dir);
        }
        return dir;
    }

    private static void writeText(File file, String text) throws Exception {
        Files.write(file.toPath(), text.getBytes("UTF-8"));
    }
}
