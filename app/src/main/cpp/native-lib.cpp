#include <jni.h>
#include <android/log.h>
#include <string.h>
#include <stddef.h>
#include <stdint.h>
#include <string>
#include <signal.h>

#define TAG "hev-tun-jni"
#define LOGI(...) __android_log_print(ANDROID_LOG_INFO, TAG, __VA_ARGS__)
#define LOGE(...) __android_log_print(ANDROID_LOG_ERROR, TAG, __VA_ARGS__)

extern "C" {
int hev_socks5_tunnel_main_from_str(const unsigned char *config_str,
                                    unsigned int config_len,
                                    int tun_fd);
__attribute__((weak)) int hev_socks5_tunnel_main_from_str_with_fd(const char *yaml, int tun_fd);
void hev_socks5_tunnel_quit(void);
void hev_socks5_tunnel_stats(size_t *tx_packets, size_t *tx_bytes,
                             size_t *rx_packets, size_t *rx_bytes);
}

namespace {
struct sigaction g_prevAbrt {};
struct sigaction g_prevSegv {};

void nativeSignalHandler(int sig, siginfo_t *info, void *ucontext)
{
    (void)ucontext;
    LOGE("native signal caught sig=%d code=%d addr=%p", sig, info ? info->si_code : 0,
         info ? info->si_addr : nullptr);

    const struct sigaction *prev = (sig == SIGABRT) ? &g_prevAbrt : &g_prevSegv;
    if (prev->sa_flags & SA_SIGINFO) {
        if (prev->sa_sigaction && prev->sa_sigaction != nativeSignalHandler) {
            prev->sa_sigaction(sig, info, ucontext);
            return;
        }
    } else if (prev->sa_handler && prev->sa_handler != SIG_IGN && prev->sa_handler != SIG_DFL) {
        prev->sa_handler(sig);
        return;
    }

    signal(sig, SIG_DFL);
    raise(sig);
}

void installSignalHandlers()
{
    struct sigaction sa {};
    sa.sa_sigaction = nativeSignalHandler;
    sa.sa_flags = SA_SIGINFO | SA_RESTART;
    sigemptyset(&sa.sa_mask);

    sigaction(SIGABRT, &sa, &g_prevAbrt);
    sigaction(SIGSEGV, &sa, &g_prevSegv);
}
} // namespace

extern "C" JNIEXPORT jint JNICALL
Java_com_znet_hev_HevTunNative_start(JNIEnv *env, jclass, jstring cfg, jint tunFd)
{
    if (!cfg)
        return -1;

    const char *config = env->GetStringUTFChars(cfg, nullptr);
    if (!config)
        return -2;

    const int fd = static_cast<int>(tunFd);
    int ret = -1;

    if (&hev_socks5_tunnel_main_from_str_with_fd) {
        ret = hev_socks5_tunnel_main_from_str_with_fd(config, fd);
    } else {
        ret = hev_socks5_tunnel_main_from_str(
            reinterpret_cast<const unsigned char *>(config),
            static_cast<unsigned int>(strlen(config)), fd);
    }

    env->ReleaseStringUTFChars(cfg, config);
    LOGI("start finished, ret=%d", ret);
    return ret;
}

extern "C" JNIEXPORT jint JNICALL
Java_com_znet_hev_HevTunNative_stop(JNIEnv *, jclass)
{
    hev_socks5_tunnel_quit();
    LOGI("stop requested");
    return 0;
}

extern "C" JNIEXPORT jstring JNICALL
Java_com_znet_hev_HevTunNative_stats(JNIEnv *env, jclass)
{
    size_t txPackets = 0;
    size_t txBytes = 0;
    size_t rxPackets = 0;
    size_t rxBytes = 0;
    hev_socks5_tunnel_stats(&txPackets, &txBytes, &rxPackets, &rxBytes);

    std::string out = "{";
    out += "\"txPackets\":" + std::to_string(static_cast<unsigned long long>(txPackets)) + ",";
    out += "\"txBytes\":" + std::to_string(static_cast<unsigned long long>(txBytes)) + ",";
    out += "\"rxPackets\":" + std::to_string(static_cast<unsigned long long>(rxPackets)) + ",";
    out += "\"rxBytes\":" + std::to_string(static_cast<unsigned long long>(rxBytes));
    out += "}";

    return env->NewStringUTF(out.c_str());
}

extern "C" JNIEXPORT jint JNICALL JNI_OnLoad(JavaVM *vm, void *)
{
    (void)vm;
    installSignalHandlers();
    LOGI("JNI_OnLoad ok, signal handlers installed");
    return JNI_VERSION_1_6;
}
