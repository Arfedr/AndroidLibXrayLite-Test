#include <jni.h>
#include <string.h>

#ifdef __cplusplus
extern "C" {
#endif

extern int hev_socks5_tunnel_main_from_str(const unsigned char *config_str,
                                           unsigned int config_len,
                                           int tun_fd);
extern void hev_socks5_tunnel_quit(void);

JNIEXPORT jint JNICALL
Java_com_example_v2raylitetest_HevBridge_start(JNIEnv *env, jclass clazz, jstring configYaml, jint tunFd) {
    (void)clazz;
    if (configYaml == NULL) {
        return -1;
    }

    const char *config = (*env)->GetStringUTFChars(env, configYaml, NULL);
    if (config == NULL) {
        return -2;
    }

    unsigned int config_len = (unsigned int)strlen(config);
    int result = hev_socks5_tunnel_main_from_str((const unsigned char *)config, config_len, (int)tunFd);

    (*env)->ReleaseStringUTFChars(env, configYaml, config);
    return result;
}

JNIEXPORT void JNICALL
Java_com_example_v2raylitetest_HevBridge_stop(JNIEnv *env, jclass clazz) {
    (void)env;
    (void)clazz;
    hev_socks5_tunnel_quit();
}

#ifdef __cplusplus
}
#endif
