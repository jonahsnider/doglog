#include "Studio.h"
#include <jni.h>
#include <string.h>

// Rust uses UTF-8, not JNI's modified UTF-8. Kotlin sends nul-terminated byte
// arrays.
JNIEXPORT jbyteArray JNICALL Java_studio_doglog_Transfers_execute(
    JNIEnv *env, jobject self, jint action, jbyteArray input,
    jbyteArray destination, jlong offset) {
  jbyte *a = (*env)->GetByteArrayElements(env, input, NULL);
  if (!a)
    return NULL;
  jbyte *b = (*env)->GetByteArrayElements(env, destination, NULL);
  char *result = NULL;
  if (b) {
    switch (action) {
    case 0:
      result = storage_request((char *)a, (char *)b);
      break;
    case 1:
      result = robot_list((char *)a);
      break;
    case 2:
      result = robot_download((char *)a, (char *)b, offset);
      break;
    case 3:
      robot_cancel();
      break;
    case 4:
      robot_reset();
      break;
    case 5:
      robot_disconnect();
      break;
    case 6:
      storage_cancel();
      break;
    }
    (*env)->ReleaseByteArrayElements(env, destination, b, JNI_ABORT);
  }
  (*env)->ReleaseByteArrayElements(env, input, a, JNI_ABORT);
  if (!result)
    return NULL;
  size_t length = strlen(result);
  jbyteArray bytes = (*env)->NewByteArray(env, length);
  if (bytes)
    (*env)->SetByteArrayRegion(env, bytes, 0, length, (jbyte *)result);
  studio_free(result);
  return bytes;
}
