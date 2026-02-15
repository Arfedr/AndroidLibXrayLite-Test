cmake_minimum_required(VERSION 3.22.1)
project(hev_tun_jni C CXX ASM)

set(CMAKE_C_STANDARD 11)
set(CMAKE_CXX_STANDARD 17)

set(HEV_ROOT ${CMAKE_SOURCE_DIR}/../jni/hev-socks5-tunnel)

file(GLOB_RECURSE YAML_SRC
    ${HEV_ROOT}/third-part/yaml/src/*.c
    ${HEV_ROOT}/third-part/yaml/src/*.S
)
add_library(yaml STATIC ${YAML_SRC})
target_include_directories(yaml PUBLIC
    ${HEV_ROOT}/third-part/yaml/include
    ${HEV_ROOT}/third-part/yaml/src
)
target_compile_definitions(yaml PRIVATE
    YAML_VERSION_MAJOR=0
    YAML_VERSION_MINOR=2
    YAML_VERSION_PATCH=5
    YAML_VERSION_STRING=\"0.2.5\"
)

file(GLOB_RECURSE LWIP_SRC
    ${HEV_ROOT}/third-part/lwip/src/*.c
    ${HEV_ROOT}/third-part/lwip/src/*.S
)
add_library(lwip STATIC ${LWIP_SRC})
target_include_directories(lwip PUBLIC
    ${HEV_ROOT}/third-part/lwip/src/include
    ${HEV_ROOT}/third-part/lwip/src/ports/include
)
target_compile_definitions(lwip PRIVATE FD_SET_DEFINED SOCKLEN_T_DEFINED)

file(GLOB_RECURSE HEV_TASK_SRC
    ${HEV_ROOT}/third-part/hev-task-system/src/*.c
)
list(APPEND HEV_TASK_SRC
    ${HEV_ROOT}/third-part/hev-task-system/src/kern/task/hev-task-execute.S
)
add_library(hev-task-system STATIC ${HEV_TASK_SRC})
target_include_directories(hev-task-system PUBLIC
    ${HEV_ROOT}/third-part/hev-task-system/src
    ${HEV_ROOT}/third-part/hev-task-system/include
)
target_compile_definitions(hev-task-system PRIVATE
    ENABLE_STACK_OVERFLOW_DETECTION
    ENABLE_MEMALLOC_SLICE
    ENABLE_IO_SPLICE_SYSCALL
    CONFIG_STACK_BACKEND=STACK_MMAP
    CONFIG_STACK_OVERFLOW_DETECTION=1
    CONFIG_MEMALLOC_SLICE_ALIGN=64
    CONFIG_MEMALLOC_SLICE_MAX_SIZE=4096
    CONFIG_MEMALLOC_SLICE_MAX_COUNT=1000
    CONFIG_SCHED_CLOCK=CLOCK_NONE
)

file(GLOB CORE_SRC ${HEV_ROOT}/src/core/src/*.c ${HEV_ROOT}/src/core/src/*.S)
add_library(hev-socks5-core STATIC ${CORE_SRC})
target_include_directories(hev-socks5-core PUBLIC
    ${HEV_ROOT}/src/core/include
    ${HEV_ROOT}/src/core/src
    ${HEV_ROOT}/third-part/hev-task-system/include
)
target_link_libraries(hev-socks5-core PUBLIC hev-task-system)

set(TUNNEL_SRC
    ${HEV_ROOT}/src/hev-config.c
    ${HEV_ROOT}/src/hev-main.c
    ${HEV_ROOT}/src/hev-mapped-dns.c
    ${HEV_ROOT}/src/hev-socks5-session-tcp.c
    ${HEV_ROOT}/src/hev-socks5-session-udp.c
    ${HEV_ROOT}/src/hev-socks5-session.c
    ${HEV_ROOT}/src/hev-socks5-tunnel.c
    ${HEV_ROOT}/src/hev-tunnel-linux.c
    ${HEV_ROOT}/src/misc/hev-exec.c
    ${HEV_ROOT}/src/misc/hev-list.c
    ${HEV_ROOT}/src/misc/hev-logger.c
    ${HEV_ROOT}/src/misc/hev-ring-buffer.c
    ${HEV_ROOT}/src/misc/hev-utils.c
)

add_library(hev-socks5-tunnel STATIC ${TUNNEL_SRC})
target_include_directories(hev-socks5-tunnel PUBLIC
    ${HEV_ROOT}/src
    ${HEV_ROOT}/src/misc
    ${HEV_ROOT}/src/core/include
    ${HEV_ROOT}/src/core/src
    ${HEV_ROOT}/third-part/yaml/include
    ${HEV_ROOT}/third-part/lwip/src/include
    ${HEV_ROOT}/third-part/lwip/src/ports/include
    ${HEV_ROOT}/third-part/hev-task-system/include
)
target_compile_definitions(hev-socks5-tunnel PRIVATE
    FD_SET_DEFINED
    SOCKLEN_T_DEFINED
    ENABLE_LIBRARY
    COMMIT_ID=\"znet\"
)

target_link_libraries(hev-socks5-tunnel
    yaml
    lwip
    hev-task-system
    hev-socks5-core
)

add_library(hev-tun-jni SHARED native-lib.cpp)
find_library(log-lib log)

target_link_libraries(hev-tun-jni
    hev-socks5-tunnel
    ${log-lib}
)
