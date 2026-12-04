package com.woam.cops;

import android.content.Context;
import android.net.wifi.WifiManager;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.BufferedWriter;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.OutputStreamWriter;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.InterfaceAddress;
import java.net.NetworkInterface;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Réseau local pour le mode Assaut.
 * - L'hôte ouvre un serveur TCP et annonce son salon en diffusion UDP chaque seconde.
 * - Les autres écoutent ces annonces (discover) puis se connectent en TCP (join).
 * Les messages sont des lignes de texte (JSON) séparées par '\n'.
 */
@CapacitorPlugin(name = "Lan")
public class LanPlugin extends Plugin {
    private static final int TCP_PORT = 47800;
    private static final int UDP_PORT = 47801;
    private static final String GAME_TAG = "cops";

    private final ExecutorService io = Executors.newCachedThreadPool();
    private final List<Peer> peers = new CopyOnWriteArrayList<>();
    private final AtomicInteger nextPeerId = new AtomicInteger(1);

    private volatile ServerSocket server;
    private volatile boolean hosting = false;
    private volatile String roomName = "";
    private volatile int roomPort = TCP_PORT;
    private volatile int protocol = 1;

    private volatile DatagramSocket discoverSocket;
    private volatile boolean discovering = false;
    private WifiManager.MulticastLock multicastLock;

    private volatile Peer hostPeer; // côté invité : la connexion vers l'hôte

    private class Peer {
        final int id;
        final Socket socket;
        final BufferedWriter writer;
        final ExecutorService out = Executors.newSingleThreadExecutor();
        volatile boolean closed = false;

        Peer(int id, Socket socket) throws IOException {
            this.id = id;
            this.socket = socket;
            this.writer = new BufferedWriter(new OutputStreamWriter(socket.getOutputStream(), StandardCharsets.UTF_8));
        }

        void send(final String line) {
            if (closed) return;
            out.execute(() -> {
                try {
                    writer.write(line);
                    writer.write('\n');
                    writer.flush();
                } catch (IOException e) {
                    close();
                }
            });
        }

        void close() {
            if (closed) return;
            closed = true;
            try { socket.close(); } catch (IOException ignored) { }
            out.shutdownNow();
        }
    }

    // ---------- Hôte ----------

    @PluginMethod
    public void host(final PluginCall call) {
        final String name = call.getString("name", "Salon");
        protocol = call.getInt("protocol", 1);
        closeAll();
        io.execute(() -> {
            try {
                ServerSocket s = new ServerSocket();
                s.setReuseAddress(true);
                try {
                    s.bind(new InetSocketAddress(TCP_PORT));
                } catch (IOException busy) {
                    s.close();
                    s = new ServerSocket();
                    s.setReuseAddress(true);
                    s.bind(new InetSocketAddress(0));
                }
                server = s;
                roomName = name;
                roomPort = s.getLocalPort();
                hosting = true;
                io.execute(this::acceptLoop);
                io.execute(this::announceLoop);
                JSObject ret = new JSObject();
                ret.put("port", roomPort);
                ret.put("ip", localIp());
                call.resolve(ret);
            } catch (IOException e) {
                call.reject("Impossible de créer le salon : " + e.getMessage());
            }
        });
    }

    private void acceptLoop() {
        while (hosting && server != null) {
            try {
                Socket socket = server.accept();
                socket.setTcpNoDelay(true);
                final Peer peer = new Peer(nextPeerId.getAndIncrement(), socket);
                peers.add(peer);
                JSObject ev = new JSObject();
                ev.put("id", peer.id);
                ev.put("ip", socket.getInetAddress().getHostAddress());
                notifyListeners("peerJoined", ev);
                io.execute(() -> readLoop(peer));
            } catch (IOException e) {
                if (!hosting) return;
            }
        }
    }

    private void announceLoop() {
        DatagramSocket ds = null;
        try {
            ds = new DatagramSocket();
            ds.setBroadcast(true);
            while (hosting) {
                JSONObject msg = new JSONObject();
                msg.put("g", GAME_TAG);
                msg.put("v", protocol);
                msg.put("name", roomName);
                msg.put("port", roomPort);
                msg.put("n", peers.size() + 1);
                byte[] data = msg.toString().getBytes(StandardCharsets.UTF_8);
                for (InetAddress addr : broadcastAddresses()) {
                    try {
                        ds.send(new DatagramPacket(data, data.length, addr, UDP_PORT));
                    } catch (IOException ignored) { }
                }
                Thread.sleep(1000);
            }
        } catch (Exception ignored) {
        } finally {
            if (ds != null) ds.close();
        }
    }

    private List<InetAddress> broadcastAddresses() {
        List<InetAddress> list = new ArrayList<>();
        try {
            list.add(InetAddress.getByName("255.255.255.255"));
            for (NetworkInterface ni : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                if (!ni.isUp() || ni.isLoopback()) continue;
                for (InterfaceAddress ia : ni.getInterfaceAddresses()) {
                    InetAddress b = ia.getBroadcast();
                    if (b != null && !list.contains(b)) list.add(b);
                }
            }
        } catch (Exception ignored) { }
        return list;
    }

    @PluginMethod
    public void kick(PluginCall call) {
        int id = call.getInt("id", -1);
        for (Peer p : peers) {
            if (p.id == id) {
                p.close();
                peers.remove(p);
            }
        }
        call.resolve();
    }

    // ---------- Recherche des salons ----------

    @PluginMethod
    public void discover(final PluginCall call) {
        stopDiscovery();
        try {
            WifiManager wifi = (WifiManager) getContext().getApplicationContext().getSystemService(Context.WIFI_SERVICE);
            if (wifi != null) {
                multicastLock = wifi.createMulticastLock("cops-lan");
                multicastLock.setReferenceCounted(false);
                multicastLock.acquire();
            }
        } catch (Exception ignored) { }
        try {
            DatagramSocket ds = new DatagramSocket(null);
            ds.setReuseAddress(true);
            ds.setBroadcast(true);
            ds.bind(new InetSocketAddress(UDP_PORT));
            discoverSocket = ds;
            discovering = true;
            io.execute(this::discoverLoop);
            call.resolve();
        } catch (IOException e) {
            call.reject("Recherche impossible : " + e.getMessage());
        }
    }

    private void discoverLoop() {
        byte[] buf = new byte[2048];
        while (discovering && discoverSocket != null) {
            try {
                DatagramPacket packet = new DatagramPacket(buf, buf.length);
                discoverSocket.receive(packet);
                String text = new String(packet.getData(), 0, packet.getLength(), StandardCharsets.UTF_8);
                JSONObject msg = new JSONObject(text);
                if (!GAME_TAG.equals(msg.optString("g"))) continue;
                JSObject ev = new JSObject();
                ev.put("name", msg.optString("name", "Salon"));
                ev.put("ip", packet.getAddress().getHostAddress());
                ev.put("port", msg.optInt("port", TCP_PORT));
                ev.put("n", msg.optInt("n", 1));
                ev.put("v", msg.optInt("v", 0));
                notifyListeners("room", ev);
            } catch (Exception e) {
                if (!discovering) return;
            }
        }
    }

    @PluginMethod
    public void stopDiscover(PluginCall call) {
        stopDiscovery();
        call.resolve();
    }

    private void stopDiscovery() {
        discovering = false;
        if (discoverSocket != null) {
            discoverSocket.close();
            discoverSocket = null;
        }
        if (multicastLock != null && multicastLock.isHeld()) {
            try { multicastLock.release(); } catch (Exception ignored) { }
        }
    }

    // ---------- Invité ----------

    @PluginMethod
    public void join(final PluginCall call) {
        final String ip = call.getString("ip");
        final int port = call.getInt("port", TCP_PORT);
        if (ip == null || ip.isEmpty()) {
            call.reject("Adresse manquante");
            return;
        }
        closeConnections();
        io.execute(() -> {
            try {
                Socket socket = new Socket();
                socket.connect(new InetSocketAddress(ip, port), 5000);
                socket.setTcpNoDelay(true);
                final Peer peer = new Peer(0, socket);
                hostPeer = peer;
                io.execute(() -> readLoop(peer));
                call.resolve();
            } catch (IOException e) {
                call.reject("Connexion impossible à " + ip + " : " + e.getMessage());
            }
        });
    }

    // ---------- Commun ----------

    private void readLoop(Peer peer) {
        try {
            BufferedReader reader = new BufferedReader(new InputStreamReader(peer.socket.getInputStream(), StandardCharsets.UTF_8));
            String line;
            while ((line = reader.readLine()) != null) {
                JSObject ev = new JSObject();
                ev.put("from", peer.id);
                ev.put("data", line);
                notifyListeners("message", ev);
            }
        } catch (IOException ignored) {
        } finally {
            boolean wasOpen = !peer.closed;
            peer.close();
            peers.remove(peer);
            if (hostPeer == peer) hostPeer = null;
            if (wasOpen) {
                JSObject ev = new JSObject();
                ev.put("id", peer.id);
                notifyListeners("peerLeft", ev);
            }
        }
    }

    @PluginMethod
    public void send(PluginCall call) {
        String data = call.getString("data");
        Integer to = call.getInt("to");
        if (data == null) {
            call.resolve();
            return;
        }
        Peer hp = hostPeer;
        if (hp != null) {
            hp.send(data);
        } else {
            for (Peer p : peers) {
                if (to == null || p.id == to) p.send(data);
            }
        }
        call.resolve();
    }

    @PluginMethod
    public void info(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("ip", localIp());
        ret.put("hosting", hosting);
        ret.put("peers", peers.size());
        call.resolve(ret);
    }

    @PluginMethod
    public void close(PluginCall call) {
        closeAll();
        call.resolve();
    }

    private void closeConnections() {
        Peer hp = hostPeer;
        hostPeer = null;
        if (hp != null) hp.close();
        for (Peer p : peers) p.close();
        peers.clear();
    }

    private void closeAll() {
        hosting = false;
        if (server != null) {
            try { server.close(); } catch (IOException ignored) { }
            server = null;
        }
        closeConnections();
        stopDiscovery();
    }

    private String localIp() {
        String fallback = "";
        try {
            for (NetworkInterface ni : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                if (!ni.isUp() || ni.isLoopback()) continue;
                for (InetAddress a : Collections.list(ni.getInetAddresses())) {
                    if (a instanceof Inet4Address && !a.isLoopbackAddress()) {
                        String ip = a.getHostAddress();
                        if (ni.getName().startsWith("wlan") || ni.getName().startsWith("ap") || ni.getName().startsWith("swlan")) return ip;
                        if (a.isSiteLocalAddress() && fallback.isEmpty()) fallback = ip;
                    }
                }
            }
        } catch (Exception ignored) { }
        return fallback;
    }

    @Override
    protected void handleOnDestroy() {
        closeAll();
        io.shutdownNow();
        super.handleOnDestroy();
    }
}
