#include <stdio.h>
#include <pthread.h>
#include <unistd.h>

pthread_mutex_t fork0;
pthread_mutex_t fork1;

void* philosopher(void* arg) {
    int id = *(int*)arg;

    for (int i = 0; i < 5; i++) {
        printf("Philosopher %d is thinking\n", id);
        sleep(1);

        if (id == 0) {
            pthread_mutex_lock(&fork0);
            pthread_mutex_lock(&fork1);
        } else {
            pthread_mutex_lock(&fork1);
            pthread_mutex_lock(&fork0);
        }

        printf("Philosopher %d is eating\n", id);
        sleep(1);

        pthread_mutex_unlock(&fork0);
        pthread_mutex_unlock(&fork1);

        printf("Philosopher %d finished eating\n", id);
    }

    return NULL;
}

int main() {
    pthread_t phil0, phil1;
    int id0 = 0, id1 = 1;

    pthread_mutex_init(&fork0, NULL);
    pthread_mutex_init(&fork1, NULL);

    pthread_create(&phil0, NULL, philosopher, &id0);
    pthread_create(&phil1, NULL, philosopher, &id1);

    pthread_join(phil0, NULL);
    pthread_join(phil1, NULL);

    pthread_mutex_destroy(&fork0);
    pthread_mutex_destroy(&fork1);

    return 0;
}