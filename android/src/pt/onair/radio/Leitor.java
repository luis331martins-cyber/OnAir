package pt.onair.radio;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.AudioAttributes;
import android.media.AudioManager;
import android.media.MediaMetadata;
import android.media.MediaPlayer;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.net.Uri;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/** Toca a emissão com o ecrã apagado e mostra os botões na notificação, no ecrã bloqueado e no Bluetooth.
    Quem decide o que tocar a seguir é a página: daqui só saem recados (Principal.contar). */
public class Leitor extends Service {
  static Leitor vivo;
  static final String CANAL = "radio";
  MediaPlayer som;
  MediaSession sessao;
  WifiManager.WifiLock wifi;
  AudioManager audio;
  int n;
  boolean aTocar, pronto, temFoco;
  float volume = 1; // baixa enquanto outra app fala; guarda-se para uma emissão que comece nessa altura
  String nome = "", sobre = "", logo = "";
  Bitmap imagem;

  final AudioManager.OnAudioFocusChangeListener foco = new AudioManager.OnAudioFocusChangeListener() {
    @Override public void onAudioFocusChange(int f) {
      if (f == AudioManager.AUDIOFOCUS_LOSS) { temFoco = false; Principal.contar("parou", n); parar(); } // outra app de música
      else if (f == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) porVolume(0);          // chamada: em direto não há pausa, só silêncio
      else if (f == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK) porVolume(.2f); // o Rumo ou outro GPS a falar; a partir do Android 8 é o próprio Android que baixa e volta a subir
      else porVolume(1);
    }
  };
  void porVolume(float v) { volume = v; if (som != null && pronto) som.setVolume(v, v); }
  /* auscultadores tirados ou Bluetooth do carro desligado: não desata a tocar no altifalante */
  final BroadcastReceiver solto = new BroadcastReceiver() {
    @Override public void onReceive(Context c, Intent i) { if (aTocar) { Principal.contar("parou", n); parar(); } }
  };

  @Override public IBinder onBind(Intent i) { return null; }
  @SuppressWarnings("deprecation")
  @Override public void onCreate() {
    super.onCreate();
    vivo = this;
    audio = (AudioManager) getSystemService(AUDIO_SERVICE);
    WifiManager w = (WifiManager) getApplicationContext().getSystemService(WIFI_SERVICE);
    if (w != null) { wifi = w.createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "onair"); wifi.setReferenceCounted(false); }
    if (Build.VERSION.SDK_INT >= 26) {
      NotificationChannel c = new NotificationChannel(CANAL, "A tocar", NotificationManager.IMPORTANCE_LOW);
      c.setShowBadge(false);
      avisos().createNotificationChannel(c);
    }
    registerReceiver(solto, new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY));
    sessao = new MediaSession(this, "OnAir");
    sessao.setFlags(MediaSession.FLAG_HANDLES_MEDIA_BUTTONS | MediaSession.FLAG_HANDLES_TRANSPORT_CONTROLS);
    sessao.setCallback(new MediaSession.Callback() {
      @Override public void onPlay() { Principal.contar("tocar", 0); }
      @Override public void onPause() { Principal.contar("parar", 0); }
      @Override public void onStop() { Principal.contar("parar", 0); }
      @Override public void onSkipToNext() { Principal.contar("seguinte", 0); }
      @Override public void onSkipToPrevious() { Principal.contar("anterior", 0); }
    });
    sessao.setActive(true);
  }

  @Override public int onStartCommand(Intent i, int f, int id) {
    String a = i == null ? null : i.getAction();
    if ("tocar".equals(a)) {
      n = i.getIntExtra("n", 0); nome = texto(i, "nome"); sobre = texto(i, "sobre");
      String l = texto(i, "logo");
      if (!l.equals(logo)) { logo = l; imagem = null; irBuscarImagem(l); }
      aTocar = true;
      try { startForeground(1, notificacao()); } catch (RuntimeException e) { Principal.contar("falhou", n); }
      abrir(texto(i, "endereco"));
    } else if (a != null) Principal.contar(a, 0); // botão da notificação
    return START_NOT_STICKY;
  }
  static String texto(Intent i, String k) { String t = i.getStringExtra(k); return t == null ? "" : t; }

  @SuppressWarnings("deprecation")
  void abrir(String endereco) {
    fechar();
    final int v = n;
    /* Pede o som só uma vez: ao religar a meio de uma instrução ou chamada, não o tira a quem está a falar */
    if (!temFoco) { volume = 1; temFoco = audio.requestAudioFocus(foco, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED; }
    if (!temFoco) { Principal.contar("parou", v); parar(); return; }
    if (wifi != null) wifi.acquire();
    mostrar(PlaybackState.STATE_BUFFERING);
    final MediaPlayer m = som = new MediaPlayer();
    m.setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build());
    m.setWakeMode(getApplicationContext(), PowerManager.PARTIAL_WAKE_LOCK);
    m.setOnPreparedListener(new MediaPlayer.OnPreparedListener() { @Override public void onPrepared(MediaPlayer x) {
      if (x != som) return;
      pronto = true; x.setVolume(volume, volume); x.start(); mostrar(PlaybackState.STATE_PLAYING); Principal.contar("tocou", v);
    } });
    m.setOnErrorListener(new MediaPlayer.OnErrorListener() { @Override public boolean onError(MediaPlayer x, int q, int e) { caiu(x, v); return true; } });
    m.setOnCompletionListener(new MediaPlayer.OnCompletionListener() { @Override public void onCompletion(MediaPlayer x) { caiu(x, v); } });
    m.setOnInfoListener(new MediaPlayer.OnInfoListener() { @Override public boolean onInfo(MediaPlayer x, int q, int e) {
      if (x == som && q == MediaPlayer.MEDIA_INFO_BUFFERING_START) Principal.contar("espera", v);
      if (x == som && q == MediaPlayer.MEDIA_INFO_BUFFERING_END) Principal.contar("tocou", v);
      return false;
    } });
    try { m.setDataSource(this, Uri.parse(endereco)); m.prepareAsync(); }
    catch (Exception e) { caiu(m, v); }
  }
  void caiu(MediaPlayer x, int v) { if (x == som) { fechar(); Principal.contar("falhou", v); } } // a página tenta outro endereço
  void fechar() { MediaPlayer m = som; som = null; pronto = false; if (m != null) m.release(); }

  /** Fica a notificação com o botão de tocar; já se pode varrer para o lado. */
  @SuppressWarnings("deprecation")
  void parar() {
    fechar(); aTocar = false;
    if (wifi != null && wifi.isHeld()) wifi.release();
    audio.abandonAudioFocus(foco); temFoco = false;
    mostrar(PlaybackState.STATE_PAUSED);
    stopForeground(false);
  }

  NotificationManager avisos() { return (NotificationManager) getSystemService(NOTIFICATION_SERVICE); }
  void mostrar(int estado) {
    sessao.setPlaybackState(new PlaybackState.Builder().setState(estado, PlaybackState.PLAYBACK_POSITION_UNKNOWN, 1)
        .setActions(PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE | PlaybackState.ACTION_PLAY_PAUSE | PlaybackState.ACTION_STOP
            | PlaybackState.ACTION_SKIP_TO_NEXT | PlaybackState.ACTION_SKIP_TO_PREVIOUS).build());
    MediaMetadata.Builder d = new MediaMetadata.Builder().putString(MediaMetadata.METADATA_KEY_TITLE, nome).putString(MediaMetadata.METADATA_KEY_ARTIST, sobre)
        .putLong(MediaMetadata.METADATA_KEY_DURATION, -1);
    if (imagem != null) d.putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, imagem);
    sessao.setMetadata(d.build());
    avisos().notify(1, notificacao());
  }
  @SuppressWarnings("deprecation")
  Notification.Action botao(int icone, String titulo, String que) {
    PendingIntent p = PendingIntent.getService(this, 0, new Intent(this, Leitor.class).setAction(que), PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0));
    return new Notification.Action.Builder(icone, titulo, p).build();
  }
  @SuppressWarnings("deprecation")
  Notification notificacao() {
    Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(this, CANAL) : new Notification.Builder(this);
    PendingIntent abrir = PendingIntent.getActivity(this, 0, new Intent(this, Principal.class), Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
    b.setSmallIcon(R.drawable.aviso).setContentTitle(nome).setContentText(sobre).setContentIntent(abrir).setColor(0xff111111)
        .setVisibility(Notification.VISIBILITY_PUBLIC).setShowWhen(false).setOngoing(aTocar)
        .addAction(botao(android.R.drawable.ic_media_previous, "Anterior", "anterior"))
        .addAction(aTocar ? botao(android.R.drawable.ic_media_pause, "Parar", "parar") : botao(android.R.drawable.ic_media_play, "Tocar", "tocar"))
        .addAction(botao(android.R.drawable.ic_media_next, "Seguinte", "seguinte"))
        .setStyle(new Notification.MediaStyle().setMediaSession(sessao.getSessionToken()).setShowActionsInCompactView(0, 1, 2));
    if (imagem != null) b.setLargeIcon(imagem);
    return b.build();
  }

  void irBuscarImagem(final String u) {
    if (!u.startsWith("https://")) return;
    new Thread() { @Override public void run() {
      try {
        HttpURLConnection c = (HttpURLConnection) new URL(u).openConnection();
        c.setConnectTimeout(8000); c.setReadTimeout(8000);
        java.io.ByteArrayOutputStream o = new java.io.ByteArrayOutputStream();
        InputStream e = c.getInputStream();
        try { byte[] t = new byte[8192]; int k; while ((k = e.read(t)) > 0 && o.size() < 3000000) o.write(t, 0, k); } finally { e.close(); }
        byte[] d = o.toByteArray();
        BitmapFactory.Options p = new BitmapFactory.Options(); p.inJustDecodeBounds = true;
        BitmapFactory.decodeByteArray(d, 0, d.length, p);
        p.inSampleSize = Math.max(1, Math.max(p.outWidth, p.outHeight) / 400); p.inJustDecodeBounds = false;
        final Bitmap b = BitmapFactory.decodeByteArray(d, 0, d.length, p);
        if (b != null) new android.os.Handler(getMainLooper()).post(new Runnable() { @Override public void run() {
          if (vivo == Leitor.this && u.equals(logo)) { imagem = b; mostrar(!aTocar ? PlaybackState.STATE_PAUSED : pronto ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_BUFFERING); }
        } });
      } catch (Exception e) { /* fica sem imagem */ }
    } }.start();
  }

  @Override public void onTaskRemoved(Intent i) { stopSelf(); } // fechar a app nas recentes desliga a rádio
  @SuppressWarnings("deprecation")
  @Override public void onDestroy() {
    fechar(); vivo = null;
    if (wifi != null && wifi.isHeld()) wifi.release();
    audio.abandonAudioFocus(foco);
    unregisterReceiver(solto); sessao.release();
    stopForeground(true); avisos().cancel(1);
    super.onDestroy();
  }
}
