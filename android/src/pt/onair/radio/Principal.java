package pt.onair.radio;

import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;

/** Mostra a OnAir publicada no site. As novidades do site chegam sem instalar outra vez. O som é do serviço Leitor. */
public class Principal extends Activity {
  static final String SITIO = "luis331martins-cyber.github.io";
  static final String CAMINHO = "/OnAir/";
  static final String ENDERECO = "https://" + SITIO + CAMINHO;
  static Principal aberta;
  WebView pagina;
  View abertura;

  @Override protected void onCreate(Bundle b) {
    super.onCreate(b);
    try { pagina = new WebView(this); }
    catch (RuntimeException e) { Toast.makeText(this, "Falta o \"Android System WebView\" neste aparelho.", Toast.LENGTH_LONG).show(); finish(); return; }
    aberta = this;
    pagina.setBackgroundColor(0xff141212);
    // Android 15 desenha por baixo das barras; a página não as conhece aqui
    pagina.setFitsSystemWindows(true);
    FrameLayout tudo = new FrameLayout(this);
    abertura = new View(this);
    abertura.setBackgroundResource(R.drawable.abertura);
    tudo.addView(pagina);
    tudo.addView(abertura);
    setContentView(tudo);
    abertura.postDelayed(new Runnable() { @Override public void run() { pronta(); } }, 20000); // nunca fica presa no símbolo
    WebSettings s = pagina.getSettings();
    s.setJavaScriptEnabled(true);
    s.setDomStorageEnabled(true);
    s.setAllowFileAccess(false);
    s.setAllowContentAccess(false);
    pagina.addJavascriptInterface(new Ponte(), "AndroidRadio");
    pagina.setWebViewClient(new WebViewClient() {
      @SuppressWarnings("deprecation") // esta versão existe em todos os Androids a partir do 5
      @Override public boolean shouldOverrideUrlLoading(WebView v, String u) { return abrirFora(u); }
      @Override public void onPageFinished(WebView v, String u) { Principal.this.pronta(); }
      @Override public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) { if (r.isForMainFrame()) semRede(); }
    });
    pagina.loadUrl(ENDERECO);
  }

  /** A página já se vê: tira o símbolo de abertura. */
  void pronta() {
    if (abertura != null) { abertura.setVisibility(View.GONE); abertura = null; }
  }

  void semRede() {
    pagina.loadDataWithBaseURL(null, "<meta name=viewport content='width=device-width'><body style='font:20px sans-serif;background:#111;color:#fff;padding:8vh 8vw'><h1 style='font-size:28px'>Sem ligação à internet</h1>"
        + "<p>Liga o aparelho à internet e tenta outra vez.</p><p><a style='color:#fff;font-size:24px' href='" + ENDERECO + "'>Tentar outra vez</a></p>", "text/html", "utf-8", null);
  }

  /** Só a OnAir abre aqui dentro, porque só ela pode mandar no leitor; o resto abre no browser. */
  boolean abrirFora(String u) {
    Uri x = Uri.parse(u);
    if (!"https".equals(x.getScheme())) return true;
    if (SITIO.equals(x.getHost()) && x.getPath() != null && x.getPath().startsWith(CAMINHO)) return false;
    try { startActivity(new Intent(Intent.ACTION_VIEW, x).addCategory(Intent.CATEGORY_BROWSABLE)); }
    catch (RuntimeException e) { Toast.makeText(this, "Não há nenhuma app para abrir isto.", Toast.LENGTH_LONG).show(); }
    return true;
  }

  /** Conta à página o que aconteceu ao som, ou que se tocou num botão da notificação. */
  static void contar(final String que, final int n) {
    final Principal p = aberta;
    if (p != null) p.runOnUiThread(new Runnable() { @Override public void run() {
      if (p.pagina != null) p.pagina.evaluateJavascript("window.onairNativo&&onairNativo('" + que + "'," + n + ")", null);
    } });
  }

  boolean pediu;
  class Ponte {
    @JavascriptInterface public void tocar(final int n, final String endereco, final String nome, final String sobre, final String logo) {
      runOnUiThread(new Runnable() { @Override public void run() {
        if (Build.VERSION.SDK_INT >= 33 && !pediu && checkSelfPermission("android.permission.POST_NOTIFICATIONS") != PackageManager.PERMISSION_GRANTED) {
          pediu = true; requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, 1);
        }
        Intent i = new Intent(Principal.this, Leitor.class).setAction("tocar").putExtra("n", n).putExtra("endereco", endereco)
            .putExtra("nome", nome).putExtra("sobre", sobre).putExtra("logo", logo);
        try { if (Build.VERSION.SDK_INT >= 26) startForegroundService(i); else startService(i); }
        catch (RuntimeException e) { contar("falhou", n); }
      } });
    }
    @JavascriptInterface public void pronta() {
      runOnUiThread(new Runnable() { @Override public void run() { Principal.this.pronta(); } });
    }
    @JavascriptInterface public void parar() {
      runOnUiThread(new Runnable() { @Override public void run() { if (Leitor.vivo != null) Leitor.vivo.parar(); } });
    }
  }

  @SuppressWarnings("deprecation")
  @Override public void onBackPressed() { moveTaskToBack(true); } // a rádio continua a tocar
  @Override protected void onDestroy() {
    if (aberta == this) { aberta = null; stopService(new Intent(this, Leitor.class)); }
    if (pagina != null) { WebView p = pagina; pagina = null; p.destroy(); }
    super.onDestroy();
  }
}
