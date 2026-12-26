package com.paperboypaddy.servicetimer.tv;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.SocketAddress;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Accepts phones without waiting for any of them. The web server asks for a
 * connection's input on its only accepting thread. On older TVs a TLS socket
 * answers that after the handshake, so one silent device would hold up all
 * others. Here the connection's own thread waits, at its first read.
 */
final class HostSockets extends ServerSocket {
    /** One device must not take every connection. The Windows kiosk has the same limit. */
    static final int PER_DEVICE = 32;

    private final ServerSocket server;
    private final Map<InetAddress, Integer> open = new ConcurrentHashMap<>();

    HostSockets(ServerSocket server) throws IOException { this.server = server; }

    @Override public Socket accept() throws IOException {
        while (true) {
            Socket socket = server.accept();
            InetAddress device = socket.getInetAddress();
            if (device == null) return new Client(socket, () -> { });
            if (open.merge(device, 1, Integer::sum) <= PER_DEVICE) return new Client(socket, () -> release(device));
            release(device);
            try { socket.close(); } catch (IOException ignored) { }
        }
    }
    private void release(InetAddress device) {
        open.computeIfPresent(device, (key, count) -> count > 1 ? count - 1 : null);
    }
    @Override public void bind(SocketAddress address) throws IOException { server.bind(address); }
    @Override public void bind(SocketAddress address, int backlog) throws IOException { server.bind(address, backlog); }
    @Override public void setReuseAddress(boolean on) throws java.net.SocketException { server.setReuseAddress(on); }
    @Override public int getLocalPort() { return server.getLocalPort(); }
    @Override public boolean isBound() { return server.isBound(); }
    @Override public boolean isClosed() { return server.isClosed(); }
    @Override public void close() throws IOException { server.close(); }

    private static final class Client extends Socket {
        private final Socket socket;

        private final Runnable released;
        private final AtomicBoolean done = new AtomicBoolean();

        Client(Socket socket, Runnable released) { this.socket = socket; this.released = released; }

        @Override public InputStream getInputStream() {
            return new InputStream() {
                @Override public int read() throws IOException { return socket.getInputStream().read(); }
                @Override public int read(byte[] bytes, int from, int length) throws IOException {
                    return socket.getInputStream().read(bytes, from, length);
                }
                @Override public int available() throws IOException { return socket.getInputStream().available(); }
                @Override public void close() throws IOException { Client.this.close(); }
            };
        }
        @Override public OutputStream getOutputStream() throws IOException { return socket.getOutputStream(); }
        @Override public InetAddress getInetAddress() { return socket.getInetAddress(); }
        @Override public void setSoTimeout(int timeout) throws java.net.SocketException { socket.setSoTimeout(timeout); }
        @Override public boolean isClosed() { return socket.isClosed(); }
        @Override public void close() throws IOException {
            try { socket.close(); }
            finally { if (done.compareAndSet(false, true)) released.run(); }
        }
    }
}
