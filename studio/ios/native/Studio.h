#include <stdint.h>

char *robot_list(const char *host);
char *robot_download(const char *path, const char *destination, uint64_t offset);
uint64_t robot_progress(void);
void robot_cancel(void);
void robot_reset(void);
void studio_free(char *value);
void robot_disconnect(void);
char *storage_request(const char *request, const char *destination);
void storage_cancel(void);
